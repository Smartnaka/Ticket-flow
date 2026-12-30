import { Request, Response, Router } from 'express';
import { db } from '../db/database';
import { resolveRequestUser } from '../middleware/appAuth';
import { TicketType } from '../types';

const router = Router();

// PATCH /api/ticket-types/:id — organizer manages one of their event's ticket tiers.
router.patch('/:id', async (req: Request, res: Response) => {
  const user = await resolveRequestUser(req);
  if (!user) return res.status(401).json({ error: 'Unauthorized' });
  if (user.role !== 'ORGANIZER' && user.role !== 'ADMIN') {
    return res.status(403).json({ error: 'Organizer permission required' });
  }

  const ticketType = db.ticketTypes.get(req.params.id);
  if (!ticketType) return res.status(404).json({ error: 'Ticket type not found' });

  const event = db.events.get(ticketType.event_id);
  if (!event) return res.status(404).json({ error: 'Event not found' });

  const organizer = Array.from(db.organizers.values()).find((profile) => profile.user_id === user.id);
  if (user.role !== 'ADMIN' && event.organizer_id !== organizer?.id && event.organizer_id !== `org_${user.id}`) {
    return res.status(403).json({ error: 'You do not own this event' });
  }

  const body: Record<string, unknown> = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body as Record<string, unknown> : {};
  const allowed = ['name', 'description', 'price_kobo', 'quantity_available', 'max_per_customer', 'sales_start', 'sales_end', 'is_active'];
  const updates = Object.fromEntries(Object.entries(body).filter(([key]) => allowed.includes(key))) as Partial<Pick<TicketType, 'name' | 'description' | 'price_kobo' | 'quantity_available' | 'max_per_customer' | 'sales_start' | 'sales_end' | 'is_active'>>;
  if (Object.keys(updates).length === 0) {
    return res.status(400).json({ error: 'No valid ticket type fields were provided' });
  }

  if (updates.name !== undefined && (typeof updates.name !== 'string' || !updates.name.trim())) {
    return res.status(400).json({ error: 'Ticket type name cannot be empty' });
  }
  if (updates.description !== undefined && typeof updates.description !== 'string') {
    return res.status(400).json({ error: 'description must be a string' });
  }
  if (updates.price_kobo !== undefined &&
      (!Number.isSafeInteger(updates.price_kobo) || Number(updates.price_kobo) < 0)) {
    return res.status(400).json({ error: 'price_kobo must be a non-negative whole number in kobo' });
  }
  if (updates.quantity_available !== undefined &&
      (!Number.isSafeInteger(updates.quantity_available) || Number(updates.quantity_available) < ticketType.quantity_sold + ticketType.quantity_reserved)) {
    return res.status(409).json({ error: 'Quantity cannot be lower than tickets already sold or reserved' });
  }
  if (updates.max_per_customer !== undefined &&
      (!Number.isSafeInteger(updates.max_per_customer) || Number(updates.max_per_customer) < 1)) {
    return res.status(400).json({ error: 'max_per_customer must be a positive whole number' });
  }
  if (updates.is_active !== undefined && typeof updates.is_active !== 'boolean') {
    return res.status(400).json({ error: 'is_active must be a boolean' });
  }
  for (const [field, value] of [['sales_start', updates.sales_start], ['sales_end', updates.sales_end]] as const) {
    if (value !== undefined && (typeof value !== 'string' || !Number.isFinite(Date.parse(value)))) {
      return res.status(400).json({ error: `${field} must be a valid date` });
    }
  }

  const nextSalesStart = updates.sales_start ?? ticketType.sales_start;
  const nextSalesEnd = updates.sales_end ?? ticketType.sales_end;
  if (new Date(nextSalesEnd) <= new Date(nextSalesStart)) {
    return res.status(400).json({ error: 'sales_end must be after sales_start' });
  }

  const nextQuantity = updates.quantity_available ?? ticketType.quantity_available;
  const nextMaxPerCustomer = updates.max_per_customer ?? ticketType.max_per_customer;
  if (nextMaxPerCustomer > nextQuantity) {
    return res.status(400).json({ error: 'max_per_customer cannot exceed ticket quantity' });
  }

  // Do not allow a tier to be reactivated after its event has ended or been cancelled.
  if (updates.is_active === true && (event.status === 'CANCELLED' || event.status === 'COMPLETED')) {
    return res.status(409).json({ error: 'Tickets cannot be reactivated for a cancelled or completed event' });
  }

  const updated = {
    ...ticketType,
    ...updates,
    name: updates.name === undefined ? ticketType.name : updates.name.trim(),
    updated_at: new Date().toISOString(),
  };
  db.ticketTypes.set(updated.id, updated);
  db.addAuditLog({
    actor_id: user.id,
    actor_role: user.role,
    action: 'TICKET_TYPE_UPDATED',
    entity_type: 'TICKET_TYPE',
    entity_id: updated.id,
    details_json: JSON.stringify({
      changed_fields: Object.keys(updates),
      event_id: event.id,
      quantity_sold: ticketType.quantity_sold,
      quantity_reserved: ticketType.quantity_reserved,
    }),
  });

  return res.json(updated);
});

export default router;
