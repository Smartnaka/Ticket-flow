import { Request, Response, Router } from 'express';
import { db } from '../db/database';
import { resolveRequestUser } from '../middleware/appAuth';
import { EmailService } from '../services/email';
import { getPaymentProvider } from '../services/payment/factory';
import { Refund } from '../types';

const router = Router();

// POST /api/refunds
router.post('/', async (req: Request, res: Response) => {
  const user = await resolveRequestUser(req);
  if (!user) return res.status(401).json({ error: 'Unauthorized' });
  if (user.role !== 'ORGANIZER' && user.role !== 'ADMIN') {
    return res.status(403).json({ error: 'Permission denied' });
  }

  const { order_id, reason, amount_kobo } = req.body;
  if (!order_id || !reason || !String(reason).trim()) {
    return res.status(400).json({ error: 'order_id and reason are required' });
  }

  const order = db.getOrderById(String(order_id));
  if (!order) return res.status(404).json({ error: 'Order not found' });

  // Ensure non-admin organizers can only refund orders belonging to their own events
  if (user.role !== 'ADMIN') {
    const event = db.getEventById(order.event_id);
    const organizer = Array.from(db.organizers.values()).find((o) => o.user_id === user.id);
    const ownsEvent = event && (event.organizer_id === organizer?.id || event.organizer_id === `org_${user.id}`);
    if (!ownsEvent) {
      return res.status(403).json({ error: 'You do not have permission to refund orders for this event' });
    }
  }

  if (order.status !== 'PAID') {
    return res.status(400).json({ error: `Cannot refund order in ${order.status} state` });
  }

  const existingRefunds = Array.from(db.refunds.values()).filter((refund) => refund.order_id === order.id);
  const reservedRefundAmount = existingRefunds
    .filter((refund) => refund.status === 'PENDING' || refund.status === 'PROCESSING' || refund.status === 'REFUNDED')
    .reduce((sum, refund) => sum + refund.amount_kobo, 0);
  const remainingRefundable = Math.max(0, order.total_kobo - reservedRefundAmount);
  const refundAmountKobo = amount_kobo === undefined || amount_kobo === null || amount_kobo === ''
    ? remainingRefundable
    : Number(amount_kobo);
  if (!Number.isSafeInteger(refundAmountKobo) || refundAmountKobo < 1 || refundAmountKobo > remainingRefundable) {
    return res.status(400).json({ error: 'Refund amount exceeds the remaining refundable balance.', remaining_refundable_kobo: remainingRefundable });
  }
  if (existingRefunds.some((refund) => refund.status === 'PENDING' || refund.status === 'PROCESSING')) {
    return res.status(409).json({ error: 'A refund is already pending for this order. Wait for the provider result before retrying.' });
  }

  // Only refund against a successful payment, preferring the most recent one.
  const paymentRecord = Array.from(db.payments.values())
    .filter((payment) => payment.order_id === order.id && ['SUCCESSFUL', 'PARTIALLY_REFUNDED'].includes(payment.status))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
  if (!paymentRecord) {
    return res.status(409).json({ error: 'No successful payment is available to refund.' });
  }

  const provider = getPaymentProvider(paymentRecord.provider);

  try {
    const refundRes = await provider.refundPayment({
      payment_reference: order.payment_reference,
      amount_kobo: refundAmountKobo,
      reason,
    });

    const refundEntry: Refund = {
      id: `ref_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      order_id: order.id,
      payment_id: paymentRecord?.id || 'pay_unknown',
      amount_kobo: refundAmountKobo,
      currency: order.currency,
      reason,
      requested_by: user.id,
      provider_reference: refundRes.refund_reference,
      status: refundRes.status,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    db.refunds.set(refundEntry.id, refundEntry);

    // A pending refund must not revoke admission before provider confirmation.
    if (refundRes.status === 'REFUNDED') {
      const cumulativeRefunded = existingRefunds
        .filter((refund) => refund.status === 'REFUNDED')
        .reduce((sum, refund) => sum + refund.amount_kobo, 0) + refundAmountKobo;
      const isFullyRefunded = cumulativeRefunded >= order.total_kobo;
      if (isFullyRefunded) {
        order.status = 'REFUNDED';
        for (const ticket of db.tickets.values()) {
          if (ticket.order_id === order.id && ticket.status !== 'USED') {
            ticket.status = 'REFUNDED';
            db.tickets.set(ticket.id, ticket);
          }
        }
      }
      order.updated_at = new Date().toISOString();
      db.orders.set(order.id, order);
      paymentRecord.status = isFullyRefunded ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
      paymentRecord.updated_at = new Date().toISOString();
      db.payments.set(paymentRecord.id, paymentRecord);
    }

    // Email notification (best-effort; do not fail refund if email delivery is down)
    try {
      await EmailService.sendRefundInitiatedEmail(order.customer_email, {
        orderId: order.id,
        refundAmountFormatted: `₦${(refundAmountKobo / 100).toLocaleString()}`,
        reason: String(reason).trim(),
      });
    } catch (emailErr) {
      console.error('Refund email notification failed:', emailErr);
    }

    db.addAuditLog({
      actor_id: user.id,
      actor_role: user.role,
      action: 'REFUND_PROCESSED',
      entity_type: 'ORDER',
      entity_id: order.id,
      details_json: JSON.stringify({ refundAmountKobo, refundRef: refundRes.refund_reference }),
    });

    res.status(201).json(refundEntry);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Refund failed' });
  }
});

// GET /api/refunds/:id (Authenticated: customer, event owner, or admin only)
router.get('/:id', async (req: Request, res: Response) => {
  const user = await resolveRequestUser(req);
  if (!user) return res.status(401).json({ error: 'Unauthorized' });

  const ref = db.refunds.get(req.params.id);
  if (!ref) return res.status(404).json({ error: 'Refund record not found' });

  const order = db.getOrderById(ref.order_id);
  const event = order ? db.getEventById(order.event_id) : undefined;
  const organizer = Array.from(db.organizers.values()).find((o) => o.user_id === user.id);

  const isCustomer = order?.customer_id === user.id || (order && order.customer_email.toLowerCase() === user.email.toLowerCase());
  const isEventOwner = event && (event.organizer_id === organizer?.id || event.organizer_id === `org_${user.id}`);

  if (user.role !== 'ADMIN' && !isCustomer && !isEventOwner) {
    return res.status(403).json({ error: 'Permission denied' });
  }

  res.json(ref);
});

export default router;
