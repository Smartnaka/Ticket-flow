import { Response, Router } from 'express';
import { db } from '../db/database';
import { AuthenticatedRequest, requireFirebaseAuth } from '../middleware/firebaseAuth';
import { Order, OrderItem } from '../types';

const router = Router();

const PLATFORM_FEE_PERCENT = Number(process.env.PLATFORM_FEE_PERCENTAGE || '5');

// POST /api/checkout (Authenticated & strictly validated quantities + event ownership)
router.post('/', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.verifiedUser!;
    const { event_id, customer_name, customer_email, customer_phone, items, idempotency_key } = req.body;

    if (!event_id || !customer_name || !customer_email || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({
        error: 'event_id, customer_name, customer_email, and at least one ticket item are required',
      });
    }

    if (items.length > 20) {
      return res.status(400).json({ error: 'Too many line items in a single order' });
    }

    const event = db.getEventById(String(event_id));
    if (!event || !event.is_published) {
      return res.status(404).json({ error: 'Event not found or unavailable' });
    }

    // Check optional idempotency key scoped to this user
    if (typeof idempotency_key === 'string' && idempotency_key.trim()) {
      for (const existingOrder of db.orders.values()) {
        if (existingOrder.idempotency_key === idempotency_key && existingOrder.customer_id === user.uid) {
          const itemsList = db.orderItems.get(existingOrder.id) || [];
          return res.json({ order: { ...existingOrder, items: itemsList }, reused: true });
        }
      }
    }

    const orderResult = db.runInTransaction(() => {
      let subtotalKobo = 0;
      const orderItemsToCreate: Omit<OrderItem, 'id' | 'order_id'>[] = [];

      for (const reqItem of items) {
        const ticketTypeId = String(reqItem?.ticket_type_id || '');
        const ticketType = db.ticketTypes.get(ticketTypeId);
        if (!ticketType || !ticketType.is_active) {
          throw new Error(`Ticket type ${ticketTypeId} is inactive or not found`);
        }

        // Verify the ticket tier actually belongs to the requested event
        if (ticketType.event_id !== event.id) {
          throw new Error(`Ticket type ${ticketType.name} does not belong to this event`);
        }

        const rawQty = Number(reqItem?.quantity);
        if (!Number.isInteger(rawQty) || rawQty < 1) {
          throw new Error(`Invalid ticket quantity for ${ticketType.name}. Must be a positive integer.`);
        }
        if (rawQty > ticketType.max_per_customer) {
          throw new Error(`Maximum allowed tickets for ${ticketType.name} is ${ticketType.max_per_customer} per order`);
        }

        const unitPriceKobo = ticketType.price_kobo;
        const itemSubtotalKobo = unitPriceKobo * rawQty;
        subtotalKobo += itemSubtotalKobo;

        const reserved = db.reserveTicketInventory(ticketType.id, rawQty);
        if (!reserved) {
          throw new Error(`Sold out! Not enough tickets remaining for ${ticketType.name}`);
        }

        orderItemsToCreate.push({
          ticket_type_id: ticketType.id,
          ticket_type_name: ticketType.name,
          quantity: rawQty,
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
        customer_name: String(customer_name).slice(0, 120),
        customer_email: user.email || String(customer_email).slice(0, 254),
        customer_phone: customer_phone ? String(customer_phone).slice(0, 40) : '',
        event_id: event.id,
        event_title: event.title,
        currency: 'NGN',
        subtotal_kobo: subtotalKobo,
        platform_fee_kobo: platformFeeKobo,
        processing_fee_kobo: processingFeeKobo,
        total_kobo: totalKobo,
        status: 'PENDING',
        payment_reference: paymentRef,
        idempotency_key: typeof idempotency_key === 'string' ? idempotency_key : undefined,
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
    });

    res.status(201).json(orderResult);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Checkout failed' });
  }
});

// GET /api/checkout/orders/:id (Owner, event organizer, or Admin only)
router.get('/orders/:id', requireFirebaseAuth, (req: AuthenticatedRequest, res: Response) => {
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

  res.json(order);
});

export default router;
