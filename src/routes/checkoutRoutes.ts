import { Response, Router } from 'express';
import { db } from '../db/database';
import { requireAppOrFirebaseAuth } from '../middleware/appAuth';
import { AuthenticatedRequest } from '../middleware/firebaseAuth';
import { EmailService } from '../services/email';
import { TicketService } from '../services/ticket';
import { Order, OrderItem } from '../types';

const router = Router();

const PLATFORM_FEE_PERCENT = Number(process.env.PLATFORM_FEE_PERCENTAGE || '5');
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function releaseOrderReservations(orderId: string) {
  const items = db.orderItems.get(orderId) || [];
  for (const item of items) {
    db.releaseTicketReservation(item.ticket_type_id, item.quantity);
  }
}

function expireOrderIfStale(order: Order): boolean {
  if (order.status === 'PENDING' && new Date(order.expires_at).getTime() <= Date.now()) {
    order.status = 'EXPIRED';
    order.updated_at = new Date().toISOString();
    db.orders.set(order.id, order);
    releaseOrderReservations(order.id);
    db.addAuditLog({
      actor_id: 'SYSTEM',
      actor_role: 'SYSTEM',
      action: 'ORDER_EXPIRED',
      entity_type: 'ORDER',
      entity_id: order.id,
      details_json: JSON.stringify({ reference: order.payment_reference }),
    });
    return true;
  }
  return false;
}

// POST /api/checkout (Authenticated, aggregated, atomic rollback on partial failure)
router.post('/', requireAppOrFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.verifiedUser!;
    if (user.isAdmin) {
      return res.status(403).json({
        error: 'Admin accounts cannot book or purchase tickets. Please sign in with an attendee account.',
      });
    }
    const { event_id, customer_name, customer_email, customer_phone, items, idempotency_key } = req.body;

    if (!event_id || !customer_name || !customer_email || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        error: 'Event, attendee name, email, and at least one ticket item are required.',
      });
    }

    const trimmedName = String(customer_name).trim();
    const normalizedEmail = String(customer_email).trim().toLowerCase();

    if (trimmedName.length < 2) {
      return res.status(400).json({ error: 'Please enter a valid attendee full name (at least 2 characters).' });
    }

    if (!EMAIL_REGEX.test(normalizedEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }

    if (items.length > 20) {
      return res.status(400).json({ error: 'Too many line items in a single order.' });
    }

    const event = db.getEventById(String(event_id));
    if (!event || !event.is_published || event.status !== 'PUBLISHED') {
      return res.status(404).json({ error: 'This event is not currently available for ticket sales.' });
    }

    // Check optional idempotency key scoped to this user
    const cleanIdempotencyKey =
      typeof idempotency_key === 'string' && idempotency_key.trim()
        ? idempotency_key.trim().slice(0, 128)
        : undefined;

    if (cleanIdempotencyKey) {
      for (const existingOrder of db.orders.values()) {
        if (existingOrder.idempotency_key === cleanIdempotencyKey && existingOrder.customer_id === user.uid) {
          expireOrderIfStale(existingOrder);
          const itemsList = db.orderItems.get(existingOrder.id) || [];
          const ticketsList = Array.from(db.tickets.values()).filter((t) => t.order_id === existingOrder.id);

          if (existingOrder.status === 'EXPIRED' || existingOrder.status === 'CANCELLED') {
            return res.status(409).json({
              error:
                existingOrder.status === 'EXPIRED'
                  ? 'Your previous reservation expired. Please start a new reservation.'
                  : 'Your previous reservation was cancelled. Please start a new reservation.',
              order_status: existingOrder.status,
            });
          }

          return res.json({
            order: { ...existingOrder, items: itemsList, tickets: ticketsList },
            reused: true,
          });
        }
      }
    }

    // Aggregate duplicate ticket_type_id line items before validating limits and stock
    const aggregatedQuantities = new Map<string, number>();
    for (const reqItem of items) {
      const ticketTypeId = String(reqItem?.ticket_type_id || '').trim();
      const rawQty = Number(reqItem?.quantity);
      if (!ticketTypeId) {
        return res.status(400).json({ error: 'Each line item must include a valid ticket_type_id.' });
      }
      if (!Number.isInteger(rawQty) || rawQty < 1) {
        return res.status(400).json({ error: 'Ticket quantities must be positive whole numbers.' });
      }
      aggregatedQuantities.set(ticketTypeId, (aggregatedQuantities.get(ticketTypeId) || 0) + rawQty);
    }

    const nowMs = Date.now();
    const orderResult = db.runInTransaction(() => {
      const reservedSoFar: Array<{ ticketTypeId: string; quantity: number }> = [];
      let subtotalKobo = 0;
      const orderItemsToCreate: Omit<OrderItem, 'id' | 'order_id'>[] = [];

      try {
        for (const [ticketTypeId, quantity] of aggregatedQuantities.entries()) {
          const ticketType = db.ticketTypes.get(ticketTypeId);
          if (!ticketType || !ticketType.is_active) {
            throw new Error(`One of the selected ticket types is no longer available.`);
          }

          if (ticketType.event_id !== event.id) {
            throw new Error(`Ticket type "${ticketType.name}" does not belong to this event.`);
          }

          if (ticketType.sales_start && Date.parse(ticketType.sales_start) > nowMs) {
            throw new Error(`Ticket sales for "${ticketType.name}" have not opened yet.`);
          }

          if (ticketType.sales_end && Date.parse(ticketType.sales_end) < nowMs) {
            throw new Error(`Ticket sales for "${ticketType.name}" have ended.`);
          }

          if (quantity > ticketType.max_per_customer) {
            throw new Error(
              `Maximum allowed for "${ticketType.name}" is ${ticketType.max_per_customer} per order.`,
            );
          }

          const unitPriceKobo = ticketType.price_kobo;
          const itemSubtotalKobo = unitPriceKobo * quantity;
          subtotalKobo += itemSubtotalKobo;

          const reserved = db.reserveTicketInventory(ticketType.id, quantity);
          if (!reserved) {
            throw new Error(`Not enough tickets remaining for "${ticketType.name}".`);
          }

          reservedSoFar.push({ ticketTypeId: ticketType.id, quantity });
          orderItemsToCreate.push({
            ticket_type_id: ticketType.id,
            ticket_type_name: ticketType.name,
            quantity,
            unit_price_kobo: unitPriceKobo,
            subtotal_kobo: itemSubtotalKobo,
          });
        }

        const platformFeeKobo = Math.round(subtotalKobo * (PLATFORM_FEE_PERCENT / 100));
        const processingFeeKobo = subtotalKobo > 0 ? 30000 : 0;
        const totalKobo = subtotalKobo + platformFeeKobo + processingFeeKobo;

        const orderId = `ord_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
        const now = new Date();
        const expiresAt = new Date(now.getTime() + 15 * 60 * 1000).toISOString();
        const paymentRef = `TW-PAY-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;

        const newOrder: Order = {
          id: orderId,
          customer_id: user.uid,
          customer_name: trimmedName.slice(0, 120),
          customer_email: normalizedEmail.slice(0, 254),
          customer_phone: customer_phone ? String(customer_phone).trim().slice(0, 40) : '',
          event_id: event.id,
          event_title: event.title,
          currency: 'NGN',
          subtotal_kobo: subtotalKobo,
          platform_fee_kobo: platformFeeKobo,
          processing_fee_kobo: processingFeeKobo,
          total_kobo: totalKobo,
          status: 'PENDING',
          payment_reference: paymentRef,
          idempotency_key: cleanIdempotencyKey,
          expires_at: expiresAt,
          created_at: now.toISOString(),
          updated_at: now.toISOString(),
        };

        db.orders.set(newOrder.id, newOrder);

        const itemsCreated: OrderItem[] = orderItemsToCreate.map((ic, idx) => ({
          id: `item_${orderId}_${idx}`,
          order_id: orderId,
          ...ic,
        }));

        db.orderItems.set(orderId, itemsCreated);

        db.addAuditLog({
          actor_id: user.uid,
          actor_role: 'CUSTOMER',
          action: 'ORDER_CREATED',
          entity_type: 'ORDER',
          entity_id: orderId,
          details_json: JSON.stringify({ totalKobo, reference: paymentRef, expiresAt }),
        });

        return { order: { ...newOrder, items: itemsCreated } };
      } catch (err) {
        // Atomic rollback: release every inventory lock acquired before the failure
        for (const resv of reservedSoFar) {
          db.releaseTicketReservation(resv.ticketTypeId, resv.quantity);
        }
        throw err;
      }
    });

    res.status(201).json(orderResult);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Checkout failed' });
  }
});

// POST /api/checkout/orders/:id/cancel (Owner or Admin cancels a pending reservation & frees stock)
router.post('/orders/:id/cancel', requireAppOrFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.verifiedUser!;
  const order = db.orders.get(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });

  if (order.customer_id !== user.uid && !user.isAdmin) {
    return res.status(403).json({ error: 'Access denied' });
  }

  if (order.status === 'PAID' || order.status === 'REFUNDED') {
    return res.status(409).json({ error: `Cannot cancel an order that is already ${order.status.toLowerCase()}.` });
  }

  if (order.status === 'CANCELLED' || order.status === 'EXPIRED') {
    return res.json({ order, status: order.status, already_released: true });
  }

  order.status = 'CANCELLED';
  order.updated_at = new Date().toISOString();
  db.orders.set(order.id, order);
  releaseOrderReservations(order.id);

  db.addAuditLog({
    actor_id: user.uid,
    actor_role: user.isAdmin ? 'ADMIN' : 'CUSTOMER',
    action: 'ORDER_CANCELLED',
    entity_type: 'ORDER',
    entity_id: order.id,
    details_json: JSON.stringify({ reference: order.payment_reference }),
  });

  res.json({ order, status: 'CANCELLED' });
});

// POST /api/checkout/orders/:id/confirm-free (Owner confirms a ₦0 free ticket order without gateway redirect)
router.post('/orders/:id/confirm-free', requireAppOrFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.verifiedUser!;
    if (user.isAdmin) {
      return res.status(403).json({
        error: 'Admin accounts cannot confirm ticket registrations. Please sign in with an attendee account.',
      });
    }
    const order = db.orders.get(req.params.id);
    if (!order) return res.status(404).json({ error: 'Order not found' });

    if (order.customer_id !== user.uid) {
      return res.status(403).json({ error: 'Access denied' });
    }

    if (order.total_kobo !== 0) {
      return res.status(400).json({ error: 'This endpoint only confirms free (₦0) orders.' });
    }

    if (order.status === 'PAID') {
      const existingTickets = Array.from(db.tickets.values()).filter((t) => t.order_id === order.id);
      return res.json({ status: 'PAID', order, tickets: existingTickets });
    }

    if (expireOrderIfStale(order)) {
      return res.status(409).json({ error: 'Your reservation expired. Please reserve your free tickets again.' });
    }

    if (order.status !== 'PENDING') {
      return res.status(409).json({ error: `Cannot confirm order in status ${order.status}.` });
    }

    order.status = 'PAID';
    order.updated_at = new Date().toISOString();
    db.orders.set(order.id, order);

    const tickets = await TicketService.generateTicketsForOrder(order.id);

    try {
      await EmailService.sendTicketConfirmationEmail(order.customer_email, {
        orderId: order.id,
        customerName: order.customer_name,
        eventTitle: order.event_title || 'Event',
        ticketCount: tickets.length,
        totalAmountFormatted: 'Free',
      });
    } catch (emailErr) {
      console.error('Confirmation email failed for free order:', emailErr);
    }

    db.addAuditLog({
      actor_id: user.uid,
      actor_role: 'CUSTOMER',
      action: 'FREE_ORDER_CONFIRMED',
      entity_type: 'ORDER',
      entity_id: order.id,
      details_json: JSON.stringify({ ticketsGenerated: tickets.length }),
    });

    res.json({ status: 'PAID', order, tickets });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Unable to confirm free registration.' });
  }
});

// GET /api/checkout/my-orders (Authenticated customer's full order history & receipts)
router.get('/my-orders', requireAppOrFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.verifiedUser!;
  const normalizedEmail = (user.email || '').toLowerCase();

  const matchingOrders = Array.from(db.orders.values())
    .filter((o) => o.customer_id === user.uid || (normalizedEmail && o.customer_email.toLowerCase() === normalizedEmail))
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  const enriched = matchingOrders.map((order) => {
    expireOrderIfStale(order);
    const current = db.orders.get(order.id) || order;
    const event = db.getEventById(current.event_id);
    const items = db.orderItems.get(current.id) || [];
    const tickets = Array.from(db.tickets.values()).filter((t) => t.order_id === current.id);
    const payment = Array.from(db.payments.values()).find((p) => p.order_id === current.id);

    return {
      ...current,
      event_title: current.event_title || event?.title || 'Event',
      event_date: event?.start_date || null,
      event_venue: event?.venue || null,
      event_city: event?.city || null,
      items,
      tickets,
      payment_provider: payment?.provider || null,
      payment_status: payment?.status || null,
    };
  });

  res.json(enriched);
});

// GET /api/checkout/orders/:id (Owner, event organizer, or Admin only)
router.get('/orders/:id', requireAppOrFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.verifiedUser!;
  const order = db.getOrderById(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });

  const event = db.getEventById(order.event_id);
  const organizer = event
    ? Array.from(db.organizers.values()).find((o) => o.id === event.organizer_id)
    : undefined;

  const isCustomer = order.customer_id === user.uid;
  const isEventOwner = organizer?.user_id === user.uid || event?.organizer_id === `org_${user.uid}`;

  if (!isCustomer && !isEventOwner && !user.isAdmin) {
    return res.status(403).json({ error: 'Access denied' });
  }

  expireOrderIfStale(order);
  res.json(db.getOrderById(order.id));
});

export default router;
