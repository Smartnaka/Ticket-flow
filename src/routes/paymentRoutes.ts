import { Response, Router } from 'express';
import { db } from '../db/database';
import { requireAppOrFirebaseAuth } from '../middleware/appAuth';
import { AuthenticatedRequest } from '../middleware/firebaseAuth';
import { EmailService } from '../services/email';
import {
  getAvailableProviders,
  getPaymentProvider,
  getProviderLabel,
  isProviderConfigured,
  normalizeProviderId,
} from '../services/payment/factory';
import { TicketService } from '../services/ticket';
import { Payment } from '../types';

const router = Router();

const ALLOWED_PROVIDERS = new Set(['paystack', 'bachs', 'bachs.io']);

function isTrustedCallbackUrl(candidate: unknown, trustedOrigins: string[]): candidate is string {
  if (typeof candidate !== 'string') return false;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    return trustedOrigins.includes(parsed.origin);
  } catch {
    return false;
  }
}

function getTrustedOrigins(req: AuthenticatedRequest): string[] {
  const candidates = [
    process.env.APP_URL,
    req.get('origin'),
    req.get('host') ? `${req.protocol}://${req.get('host')}` : undefined,
    req.get('x-forwarded-host')
      ? `${req.get('x-forwarded-proto') || req.protocol}://${req.get('x-forwarded-host')}`
      : undefined,
  ];
  const origins = new Set<string>();
  for (const c of candidates) {
    if (!c) continue;
    try {
      origins.add(new URL(c).origin);
    } catch {
      // Ignore malformed origin header
    }
  }
  return Array.from(origins);
}

function expireOrderIfStale(orderId: string): boolean {
  const order = db.orders.get(orderId);
  if (!order || order.status !== 'PENDING') return false;
  if (new Date(order.expires_at).getTime() <= Date.now()) {
    order.status = 'EXPIRED';
    order.updated_at = new Date().toISOString();
    db.orders.set(order.id, order);
    const items = db.orderItems.get(order.id) || [];
    for (const item of items) {
      db.releaseTicketReservation(item.ticket_type_id, item.quantity);
    }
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

// GET /api/payments/providers (Public metadata — never exposes API keys)
router.get('/providers', (_req, res: Response) => {
  res.json(getAvailableProviders());
});

// POST /api/payments/initialize (Order owner only — live provider APIs only)
router.post('/initialize', requireAppOrFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
  const user = req.verifiedUser!;
  const { order_id, provider_name, callback_url } = req.body;

  if (!order_id) {
    return res.status(400).json({ error: 'order_id is required' });
  }

  const order = db.getOrderById(String(order_id));
  if (!order) {
    return res.status(404).json({ error: 'Order not found' });
  }

  if (user.isAdmin) {
    return res.status(403).json({ error: 'Admin accounts cannot purchase tickets or initialize payments.' });
  }

  if (order.customer_id !== user.uid) {
    return res.status(403).json({ error: 'Access denied' });
  }

  if (order.status === 'PAID') {
    return res.status(409).json({ error: 'This order has already been paid.' });
  }

  if (order.status === 'CANCELLED' || order.status === 'REFUNDED') {
    return res.status(409).json({ error: `This order is ${order.status.toLowerCase()} and cannot be paid.` });
  }

  if (order.status === 'EXPIRED' || expireOrderIfStale(order.id)) {
    return res.status(409).json({ error: 'Your ticket reservation expired. Start a new reservation.' });
  }

  if (order.total_kobo <= 0) {
    return res.status(400).json({ error: 'Free orders do not require payment initialization.' });
  }

  const normalizedProvider = typeof provider_name === 'string' ? provider_name.toLowerCase().trim() : '';
  if (normalizedProvider && !ALLOWED_PROVIDERS.has(normalizedProvider)) {
    return res.status(400).json({ error: 'Unsupported payment provider. Choose Paystack or Bachs.io.' });
  }

  const providerId = normalizeProviderId(normalizedProvider || undefined);
  if (!isProviderConfigured(providerId)) {
    const label = getProviderLabel(providerId);
    const envName = providerId === 'bachs' ? 'BACHS_SECRET_KEY' : 'PAYSTACK_SECRET_KEY';
    return res.status(503).json({
      error: `${label} is not configured on the server yet. Set ${envName} to accept live payments.`,
      order_preserved: true,
      expires_at: order.expires_at,
    });
  }

  const provider = getPaymentProvider(providerId);
  const trustedOrigins = getTrustedOrigins(req);
  const fallbackBaseUrl = (trustedOrigins[0] || process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');

  try {
    const safeCallback = isTrustedCallbackUrl(callback_url, trustedOrigins)
      ? callback_url
      : `${fallbackBaseUrl}/?ref=${encodeURIComponent(order.payment_reference)}`;

    const initResponse = await provider.initializePayment({
      order_id: order.id,
      amount_kobo: order.total_kobo,
      currency: order.currency,
      email: order.customer_email,
      customer_email: order.customer_email,
      customer_name: order.customer_name,
      reference: order.payment_reference,
      callback_url: safeCallback,
    });

    const paymentRecord: Payment = {
      id: `pay_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      order_id: order.id,
      amount_kobo: order.total_kobo,
      currency: order.currency,
      provider: provider.name,
      provider_reference: order.payment_reference,
      provider_session_id: initResponse.access_code || undefined,
      status: 'PENDING',
      authorization_url: initResponse.authorization_url,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    db.payments.set(paymentRecord.id, paymentRecord);

    db.addAuditLog({
      actor_id: user.uid,
      actor_role: 'CUSTOMER',
      action: 'PAYMENT_INITIALIZED',
      entity_type: 'PAYMENT',
      entity_id: paymentRecord.id,
      details_json: JSON.stringify({ provider: provider.name, reference: order.payment_reference }),
    });

    res.json({
      authorization_url: initResponse.authorization_url,
      reference: order.payment_reference,
      provider: provider.name,
      expires_at: order.expires_at,
    });
  } catch (err: any) {
    res.status(502).json({
      error: err.message || 'Failed to initialize payment gateway.',
      order_preserved: true,
      expires_at: order.expires_at,
    });
  }
});

// GET /api/payments/verify/:reference (Order owner, event organizer, or Admin only)
router.get('/verify/:reference', requireAppOrFirebaseAuth, async (req: AuthenticatedRequest, res: Response) => {
  const user = req.verifiedUser!;
  const { reference } = req.params;
  const order = db.getOrderByReference(reference);

  if (!order) {
    return res.status(404).json({ error: 'Order not found' });
  }

  const event = db.getEventById(order.event_id);
  const organizer = event
    ? Array.from(db.organizers.values()).find((o) => o.id === event.organizer_id)
    : undefined;
  const isOwner = order.customer_id === user.uid;
  const isEventOwner = organizer?.user_id === user.uid || event?.organizer_id === `org_${user.uid}`;

  if (!isOwner && !isEventOwner && !user.isAdmin) {
    return res.status(403).json({ error: 'Access denied' });
  }

  if (order.status === 'PAID') {
    try {
      const tickets = await TicketService.generateTicketsForOrder(order.id);
      return res.json({ status: 'PAID', fulfillment_status: 'COMPLETE', order, tickets });
    } catch (err: any) {
      console.error('Paid order ticket fulfilment retry failed:', err);
      return res.status(503).json({
        status: 'PAID',
        fulfillment_status: 'PENDING',
        error: 'Payment was received, but ticket generation is still pending. Please retry shortly.',
        order_id: order.id,
      });
    }
  }

  if (order.status === 'CANCELLED' || order.status === 'REFUNDED' || order.status === 'EXPIRED') {
    return res.json({ status: order.status, order, tickets: [] });
  }

  const latestPayment = Array.from(db.payments.values())
    .filter((p) => p.order_id === order.id)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];

  const providerId = normalizeProviderId(latestPayment?.provider);
  const provider = getPaymentProvider(providerId);
  const verifyTarget =
    providerId === 'bachs' && latestPayment?.provider_session_id
      ? latestPayment.provider_session_id
      : reference;

  try {
    const verifyRes = await provider.verifyPayment(verifyTarget);

    if (verifyRes.status === 'SUCCESSFUL') {
      // The gateway must confirm the exact amount and currency for this order.
      // Accepting an overpayment can hide a reference mix-up or tampered transaction.
      const amountMatches = verifyRes.amount_kobo === order.total_kobo;
      const currencyMatches =
        typeof verifyRes.currency === 'string' &&
        verifyRes.currency.toUpperCase() === order.currency.toUpperCase();

      if (!amountMatches || !currencyMatches) {
        db.addAuditLog({
          actor_id: 'SYSTEM',
          actor_role: 'SYSTEM',
          action: 'PAYMENT_AMOUNT_MISMATCH',
          entity_type: 'ORDER',
          entity_id: order.id,
          details_json: JSON.stringify({
            expected: order.total_kobo,
            received: verifyRes.amount_kobo,
            expectedCurrency: order.currency,
            receivedCurrency: verifyRes.currency,
          }),
        });
        return res.status(409).json({
          error: 'Payment amount or currency did not match the order total. Contact support.',
          status: order.status,
          order,
        });
      }

      order.status = 'PAID';
      order.updated_at = new Date().toISOString();
      db.orders.set(order.id, order);

      for (const p of db.payments.values()) {
        if (p.order_id === order.id || p.provider_reference === reference) {
          p.status = 'SUCCESSFUL';
          p.channel = verifyRes.channel || p.channel;
          p.updated_at = new Date().toISOString();
          db.payments.set(p.id, p);
        }
      }

      const tickets = await TicketService.generateTicketsForOrder(order.id);

      try {
        await EmailService.sendTicketConfirmationEmail(order.customer_email, {
          orderId: order.id,
          customerName: order.customer_name,
          eventTitle: order.event_title || 'Event',
          ticketCount: tickets.length,
          totalAmountFormatted: `₦${(order.total_kobo / 100).toLocaleString()}`,
        });
      } catch (emailErr) {
        console.error('Confirmation email failed after payment verify:', emailErr);
      }

      return res.json({ status: 'PAID', order, tickets });
    }

    expireOrderIfStale(order.id);
    const refreshedOrder = db.getOrderById(order.id)!;
    return res.json({ status: refreshedOrder.status, order: refreshedOrder, tickets: [] });
  } catch (err: any) {
    return res.status(502).json({
      error: err.message || 'Unable to verify payment right now. Try again shortly.',
      status: order.status,
      order,
    });
  }
});

export default router;
