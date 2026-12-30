import { Request, Response, Router } from 'express';
import { db } from '../db/database';
import { resolveRequestUser } from '../middleware/appAuth';
import { Event } from '../types';

const router = Router();

function enrichAdminEvent(event: Event) {
  const ticketTypes = Array.from(db.ticketTypes.values()).filter((tier) => tier.event_id === event.id);
  const orders = Array.from(db.orders.values()).filter((order) => order.event_id === event.id);
  return {
    ...event,
    ticket_types: ticketTypes,
    sold_count: ticketTypes.reduce((sum, tier) => sum + tier.quantity_sold, 0),
    reserved_count: ticketTypes.reduce((sum, tier) => sum + tier.quantity_reserved, 0),
    order_count: orders.length,
    paid_order_count: orders.filter((order) => order.status === 'PAID').length,
    revenue_kobo: orders.filter((order) => order.status === 'PAID').reduce((sum, order) => sum + order.subtotal_kobo, 0),
  };
}

async function requireAdmin(req: Request, res: Response) {
  const user = await resolveRequestUser(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required.' });
    return null;
  }
  if (user.role !== 'ADMIN') {
    res.status(403).json({ error: 'Admin access required.' });
    return null;
  }
  return user;
}

// GET /api/admin/events — includes drafts, published, cancelled and completed events.
router.get('/events', async (req: Request, res: Response) => {
  const user = await requireAdmin(req, res);
  if (!user) return;
  const events = Array.from(db.events.values())
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .map(enrichAdminEvent);
  res.json(events);
});

// PATCH /api/admin/events/:id/moderation
// Disable takes an event out of public discovery. Restore requires an explicit
// safe destination status so cancelled/completed events are never revived accidentally.
router.patch('/events/:id/moderation', async (req: Request, res: Response) => {
  const user = await requireAdmin(req, res);
  if (!user) return;

  const event = db.getEventById(req.params.id);
  if (!event) return res.status(404).json({ error: 'Event not found.' });

  const action = req.body?.action;
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (action !== 'disable' && action !== 'restore') {
    return res.status(400).json({ error: 'action must be disable or restore.' });
  }
  if (reason.length < 10 || reason.length > 500) {
    return res.status(400).json({ error: 'A moderation reason between 10 and 500 characters is required.' });
  }

  const previousStatus = event.status;
  if (action === 'disable') {
    if (event.status === 'CANCELLED' || event.status === 'COMPLETED') {
      return res.status(409).json({ error: 'Cancelled or completed events cannot be disabled through moderation.' });
    }
    if (event.status === 'DRAFT' && !event.is_published) {
      return res.status(409).json({ error: 'Event is already unavailable to the public.' });
    }
    event.status = 'DRAFT';
    event.is_published = false;
  } else {
    if (event.status !== 'DRAFT' || event.is_published) {
      return res.status(409).json({ error: 'Only a moderated draft event can be restored.' });
    }
    const restoreStatus = req.body?.restore_status ?? 'PUBLISHED';
    if (restoreStatus !== 'PUBLISHED' && restoreStatus !== 'DRAFT') {
      return res.status(400).json({ error: 'restore_status must be PUBLISHED or DRAFT.' });
    }
    event.status = restoreStatus;
    event.is_published = restoreStatus === 'PUBLISHED';
  }

  event.updated_at = new Date().toISOString();
  db.events.set(event.id, event);
  db.addAuditLog({
    actor_id: user.id,
    actor_role: user.role,
    action: action === 'disable' ? 'ADMIN_EVENT_DISABLED' : 'ADMIN_EVENT_RESTORED',
    entity_type: 'EVENT',
    entity_id: event.id,
    details_json: JSON.stringify({
      title: event.title,
      reason,
      previous_status: previousStatus,
      next_status: event.status,
    }),
  });

  return res.json({ event: enrichAdminEvent(event), moderation: { action, reason } });
});


// GET /api/admin/transactions — payment, refund and ticket-fulfilment monitoring.
router.get('/transactions', async (req: Request, res: Response) => {
  const user = await requireAdmin(req, res);
  if (!user) return;

  const requestedLimit = Number(req.query.limit ?? 100);
  const limit = Number.isInteger(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 200) : 100;
  const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : '';
  const query = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

  const rows = Array.from(db.orders.values()).map((order) => {
    const payments = Array.from(db.payments.values())
      .filter((payment) => payment.order_id === order.id)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    const refunds = Array.from(db.refunds.values())
      .filter((refund) => refund.order_id === order.id)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    const tickets = Array.from(db.tickets.values()).filter((ticket) => ticket.order_id === order.id);
    const expectedTickets = (db.orderItems.get(order.id) || []).reduce((sum, item) => sum + item.quantity, 0);
    const successfulPayment = payments.find((payment) => payment.status === 'SUCCESSFUL' || payment.status === 'REFUNDED' || payment.status === 'PARTIALLY_REFUNDED');
    const latestPayment = payments[0];
    const latestRefund = refunds[0];
    const fulfillmentStatus = order.status !== 'PAID'
      ? 'NOT_REQUIRED'
      : tickets.length >= expectedTickets && expectedTickets > 0 ? 'COMPLETE' : 'PENDING';

    return {
      id: order.id,
      reference: order.payment_reference,
      created_at: order.created_at,
      updated_at: order.updated_at,
      customer_name: order.customer_name,
      customer_email: order.customer_email,
      customer_id: order.customer_id,
      event_id: order.event_id,
      event_title: order.event_title || db.getEventById(order.event_id)?.title || 'Event unavailable',
      amount_kobo: order.total_kobo,
      currency: order.currency,
      order_status: order.status,
      payment_status: successfulPayment?.status || latestPayment?.status || 'NOT_INITIALIZED',
      payment_provider: latestPayment?.provider || null,
      provider_reference: latestPayment?.provider_reference || null,
      refund_status: latestRefund?.status || 'NONE',
      refund_amount_kobo: refunds.reduce((sum, refund) => sum + (refund.status === 'REFUNDED' ? refund.amount_kobo : 0), 0),
      refundable_remaining_kobo: Math.max(0, order.total_kobo - refunds.reduce((sum, refund) => sum + (['PENDING', 'PROCESSING', 'REFUNDED'].includes(refund.status) ? refund.amount_kobo : 0), 0)),
      ticket_count: tickets.length,
      expected_ticket_count: expectedTickets,
      fulfillment_status: fulfillmentStatus,
    };
  }).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));

  const filtered = rows.filter((row) => {
    const statusMatches = !statusFilter || [row.order_status, row.payment_status, row.refund_status, row.fulfillment_status].some((value) => value === statusFilter);
    const searchMatches = !query || [row.reference, row.id, row.customer_name, row.customer_email, row.event_title, row.payment_provider || ''].some((value) => value.toLowerCase().includes(query));
    return statusMatches && searchMatches;
  });

  return res.json({ transactions: filtered.slice(0, limit), total: filtered.length, limit });
});

export default router;
