import { Request, Response, Router } from 'express';
import { db } from '../db/database';
import { resolveRequestUser } from '../middleware/appAuth';
import { Event, TicketType } from '../types';

const router = Router();

function slugify(text: string): string {
  return text
    .toString()
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^\w\-]+/g, '')
    .replace(/\-\-+/g, '-');
}

// GET /api/events (Public list with filtering & search)
router.get('/', (req: Request, res: Response) => {
  const { category, search, published } = req.query;
  const isPublishedOnly = published !== 'false';

  const eventsList = db.getAllEvents({
    publishedOnly: isPublishedOnly,
    category: category as string,
    search: search as string,
  });

  // Attach ticket types to each event
  const enriched = eventsList.map((e) => {
    const ttypes = Array.from(db.ticketTypes.values()).filter((tt) => tt.event_id === e.id);
    return { ...e, ticket_types: ttypes };
  });

  res.json(enriched);
});

const VALID_EVENT_STATUSES = ['DRAFT', 'PUBLISHED', 'CANCELLED', 'COMPLETED'] as const;

function enrichEventForOrganizer(event: Event) {
  const ttypes = Array.from(db.ticketTypes.values()).filter((tt) => tt.event_id === event.id);
  const sold_count = ttypes.reduce((sum, tt) => sum + tt.quantity_sold, 0);
  const reserved_count = ttypes.reduce((sum, tt) => sum + tt.quantity_reserved, 0);
  const order_count = Array.from(db.orders.values()).filter(
    (o) => o.event_id === event.id && (o.status === 'PAID' || o.status === 'PENDING' || o.status === 'REFUNDED')
  ).length;
  const revenue_kobo = Array.from(db.orders.values())
    .filter((o) => o.event_id === event.id && o.status === 'PAID')
    .reduce((sum, o) => sum + o.subtotal_kobo, 0);

  return { ...event, ticket_types: ttypes, sold_count, reserved_count, order_count, revenue_kobo };
}

// GET /api/events/mine/list (Organizer's own events, or all events for Admin)
router.get('/mine/list', async (req: Request, res: Response) => {
  const user = await resolveRequestUser(req);
  if (!user) return res.status(401).json({ error: 'Unauthorized' });
  if (user.role !== 'ORGANIZER' && user.role !== 'ADMIN') {
    return res.status(403).json({ error: 'Organizer permission required' });
  }

  const organizerProfile = Array.from(db.organizers.values()).find((o) => o.user_id === user.id);
  const eventsList = Array.from(db.events.values()).filter((evt) => {
    if (user.role === 'ADMIN') return true;
    return evt.organizer_id === organizerProfile?.id || evt.organizer_id === `org_${user.id}`;
  });

  eventsList.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  res.json(eventsList.map(enrichEventForOrganizer));
});

// GET /api/events/:slug
router.get('/:slug', async (req: Request, res: Response) => {
  const { slug } = req.params;
  let event = db.getEventBySlug(slug);
  if (!event) {
    event = db.getEventById(slug);
  }

  if (!event) {
    return res.status(404).json({ error: 'Event not found' });
  }

  if (!event.is_published || event.status !== 'PUBLISHED') {
    const user = await resolveRequestUser(req);
    const organizer = Array.from(db.organizers.values()).find((o) => o.user_id === user?.id);
    const isOwnerOrAdmin =
      user && (user.role === 'ADMIN' || event.organizer_id === organizer?.id || event.organizer_id === `org_${user.id}`);
    if (!isOwnerOrAdmin) {
      return res.status(404).json({ error: 'Event not found' });
    }
  }

  const ttypes = Array.from(db.ticketTypes.values()).filter((tt) => tt.event_id === event!.id && tt.is_active);
  const organizerProfile = Array.from(db.organizers.values()).find((o) => o.id === event!.organizer_id);

  res.json({
    ...event,
    ticket_types: ttypes,
    organizer: organizerProfile,
  });
});

// POST /api/events (Organizer creates event)
router.post('/', async (req: Request, res: Response) => {
  const user = await resolveRequestUser(req);
  if (!user) return res.status(401).json({ error: 'Unauthorized' });
  if (user.role !== 'ORGANIZER' && user.role !== 'ADMIN') {
    return res.status(403).json({ error: 'Organizer permission required' });
  }

  const {
    title,
    description,
    cover_image,
    location,
    venue,
    city,
    country,
    category,
    start_date,
    end_date,
    max_capacity,
    ticket_types,
  } = req.body;

  const requiredTextFields = [title, description, venue, location, city, country, category];
  if (requiredTextFields.some((value) => typeof value !== 'string' || !value.trim()) ||
      typeof start_date !== 'string' || typeof end_date !== 'string' ||
      !Array.isArray(ticket_types) || ticket_types.length === 0) {
    return res.status(400).json({ error: 'title, description, location, venue, city, country, category, dates, and at least one ticket type are required' });
  }
  if (!Number.isFinite(Date.parse(start_date)) || !Number.isFinite(Date.parse(end_date)) || new Date(end_date) <= new Date(start_date)) {
    return res.status(400).json({ error: 'Event dates must be valid and end_date must be after start_date' });
  }

  const invalidTicketType = ticket_types.some((tt: any) => {
    if (!tt || typeof tt.name !== 'string' || !tt.name.trim()) return true;
    const price = Number(tt.price);
    const quantity = Number(tt.quantity);
    const maxPerCustomer = tt.max_per_customer === undefined ? Math.min(5, quantity) : Number(tt.max_per_customer);
    const priceInKobo = Math.round(price * 100);
    return !Number.isFinite(price) || price < 0 ||
      Math.abs(price * 100 - priceInKobo) > 1e-7 || !Number.isSafeInteger(priceInKobo) ||
      !Number.isSafeInteger(quantity) || quantity < 1 ||
      !Number.isSafeInteger(maxPerCustomer) || maxPerCustomer < 1 || maxPerCustomer > quantity;
  });
  if (invalidTicketType) {
    return res.status(400).json({ error: 'Each ticket type requires a name, price with at most 2 decimal places, positive integer quantity, and max_per_customer between 1 and its quantity' });
  }

  const totalTicketQuantity = ticket_types.reduce((sum: number, tt: any) => sum + Number(tt.quantity), 0);
  const capacity = max_capacity === undefined ? Math.max(500, totalTicketQuantity) : Number(max_capacity);
  if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity < totalTicketQuantity) {
    return res.status(400).json({ error: 'max_capacity must be a positive whole number and cannot be lower than the total ticket quantity' });
  }

  let organizerProfile = Array.from(db.organizers.values()).find((o) => o.user_id === user.id);
  if (!organizerProfile) {
    organizerProfile = {
      id: `org_${user.id}`,
      user_id: user.id,
      organization_name: `${user.name} Events`,
      is_verified: true,
      created_at: new Date().toISOString(),
    };
    db.organizers.set(organizerProfile.id, organizerProfile);
  }

  let baseSlug = slugify(title);
  let slug = baseSlug;
  let counter = 1;
  while (db.getEventBySlug(slug)) {
    slug = `${baseSlug}-${counter}`;
    counter++;
  }

  const eventId = `evt_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
  const now = new Date().toISOString();

  const newEvent: Event = {
    id: eventId,
    organizer_id: organizerProfile.id,
    organizer_name: organizerProfile.organization_name,
    title: title.trim(),
    slug,
    description,
    cover_image: cover_image || '',
    location, venue, city, country, category,
    start_date,
    end_date,
    status: 'PUBLISHED',
    is_published: true,
    ticket_sales_start: now,
    ticket_sales_end: start_date,
    max_capacity: capacity,
    created_at: now,
    updated_at: now,
  };

  // Build ticket tiers before writing. Event and tiers are persisted atomically.
  const createdTicketTypes: TicketType[] = ticket_types.map((tt: any) => {
    const priceNaira = Number(tt.price);
    return {
      id: `tt_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      event_id: eventId,
      name: tt.name.trim(),
      description: tt.description || '',
      price_kobo: Math.round(priceNaira * 100),
      currency: 'NGN',
      quantity_available: Number(tt.quantity) || 100,
      quantity_reserved: 0,
      quantity_sold: 0,
      sales_start: now,
      sales_end: start_date,
      max_per_customer: tt.max_per_customer === undefined ? Math.min(5, Number(tt.quantity)) : Number(tt.max_per_customer),
      is_active: true,
      created_at: now,
      updated_at: now,
    };
  });

  db.persistEventWithTicketTypes(newEvent, createdTicketTypes);

  db.addAuditLog({
    actor_id: user.id,
    actor_role: user.role,
    action: 'EVENT_CREATED',
    entity_type: 'EVENT',
    entity_id: newEvent.id,
    details_json: JSON.stringify({ title: newEvent.title, slug: newEvent.slug }),
  });

  res.status(201).json({ ...newEvent, ticket_types: createdTicketTypes });
});

// GET /api/events/:id/attendees (Owner or Admin only)
router.get('/:id/attendees', async (req: Request, res: Response) => {
  const user = await resolveRequestUser(req);
  if (!user) return res.status(401).json({ error: 'Unauthorized' });

  const event = db.getEventById(req.params.id);
  if (!event) return res.status(404).json({ error: 'Event not found' });

  const organizer = Array.from(db.organizers.values()).find((o) => o.user_id === user.id);
  if (user.role !== 'ADMIN' && event.organizer_id !== organizer?.id && event.organizer_id !== `org_${user.id}`) {
    return res.status(403).json({ error: 'You do not own this event' });
  }

  const attendees = Array.from(db.tickets.values())
    .filter((t) => t.event_id === event.id)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .map((t) => {
      const order = db.orders.get(t.order_id);
      return {
        id: t.id,
        order_id: t.order_id,
        ticket_number: t.ticket_number,
        ticket_type_name: t.ticket_type_name,
        attendee_name: t.customer_name,
        attendee_email: t.customer_email,
        status: t.status,
        order_status: order?.status || 'UNKNOWN',
        checked_in_at: t.scanned_at || null,
        created_at: t.created_at,
      };
    });

  res.json(attendees);
});

// PATCH /api/events/:id (Update Event)
router.patch('/:id', async (req: Request, res: Response) => {
  const user = await resolveRequestUser(req);
  if (!user) return res.status(401).json({ error: 'Unauthorized' });

  const event = db.getEventById(req.params.id);
  if (!event) return res.status(404).json({ error: 'Event not found' });
  const organizer = Array.from(db.organizers.values()).find((profile) => profile.user_id === user.id);
  if (user.role !== 'ADMIN' && event.organizer_id !== organizer?.id && event.organizer_id !== `org_${user.id}`) {
    return res.status(403).json({ error: 'You do not own this event' });
  }

  const allowedFields = [
    'title',
    'description',
    'cover_image',
    'location',
    'venue',
    'city',
    'country',
    'category',
    'start_date',
    'end_date',
    'status',
    'is_published',
    'ticket_sales_start',
    'ticket_sales_end',
    'max_capacity',
  ];
  const updates: Record<string, any> = Object.fromEntries(
    Object.entries(req.body || {}).filter(([key]) => allowedFields.includes(key))
  );

  if (Object.keys(updates).length === 0) {
    return res.status(400).json({ error: 'No valid event fields were provided' });
  }

  const textFields = ['title', 'description', 'cover_image', 'location', 'venue', 'city', 'country', 'category'];
  for (const field of textFields) {
    if (updates[field] !== undefined && typeof updates[field] !== 'string') {
      return res.status(400).json({ error: `${field} must be a string` });
    }
  }
  for (const field of ['title', 'description', 'location', 'venue', 'city', 'country', 'category']) {
    if (updates[field] !== undefined && !updates[field].trim()) {
      return res.status(400).json({ error: `${field} cannot be empty` });
    }
  }

  if (updates.status !== undefined) {
    if (!VALID_EVENT_STATUSES.includes(updates.status)) {
      return res.status(400).json({ error: `Invalid status. Must be one of: ${VALID_EVENT_STATUSES.join(', ')}` });
    }
    updates.is_published = updates.status === 'PUBLISHED';
  } else if (updates.is_published !== undefined) {
    if (typeof updates.is_published !== 'boolean') {
      return res.status(400).json({ error: 'is_published must be a boolean' });
    }
    updates.status = updates.is_published ? 'PUBLISHED' : 'DRAFT';
  }

  const nextStart = updates.start_date ?? event.start_date;
  const nextEnd = updates.end_date ?? event.end_date;
  if (updates.start_date !== undefined || updates.end_date !== undefined) {
    if (typeof nextStart !== 'string' || typeof nextEnd !== 'string' ||
        !Number.isFinite(Date.parse(nextStart)) || !Number.isFinite(Date.parse(nextEnd)) ||
        new Date(nextEnd) <= new Date(nextStart)) {
      return res.status(400).json({ error: 'Event dates must be valid and end_date must be after start_date' });
    }
  }

  for (const field of ['ticket_sales_start', 'ticket_sales_end']) {
    if (updates[field] !== undefined &&
        (typeof updates[field] !== 'string' || !Number.isFinite(Date.parse(updates[field])))) {
      return res.status(400).json({ error: `${field} must be a valid date` });
    }
  }

  if (updates.ticket_sales_start !== undefined || updates.ticket_sales_end !== undefined) {
    const salesStart = updates.ticket_sales_start ?? event.ticket_sales_start;
    const salesEnd = updates.ticket_sales_end ?? event.ticket_sales_end;
    if (new Date(salesEnd) <= new Date(salesStart)) {
      return res.status(400).json({ error: 'ticket_sales_end must be after ticket_sales_start' });
    }
  }

  if (updates.max_capacity !== undefined) {
    const cap = Number(updates.max_capacity);
    const eventTicketTypes = Array.from(db.ticketTypes.values()).filter((tt) => tt.event_id === event.id);
    const committedTickets = eventTicketTypes.reduce((sum, tt) => sum + tt.quantity_sold + tt.quantity_reserved, 0);
    if (!Number.isSafeInteger(cap) || cap < 1 || cap < committedTickets) {
      return res.status(400).json({ error: 'max_capacity must be a positive whole number and cannot be lower than sold and reserved tickets' });
    }
    updates.max_capacity = cap;
  }

  if (updates.title !== undefined) {
    const title = updates.title.trim();
    if (title.length < 2) {
      return res.status(400).json({ error: 'Event title must be at least 2 characters' });
    }
    const nextSlug = slugify(title);
    const slugOwner = db.getEventBySlug(nextSlug);
    if (slugOwner && slugOwner.id !== event.id) {
      return res.status(409).json({ error: 'An event with a similar title already exists' });
    }
    updates.title = title;
    updates.slug = nextSlug;
  }

  Object.assign(event, updates, { updated_at: new Date().toISOString() });
  db.events.set(event.id, event);

  db.addAuditLog({
    actor_id: user.id,
    actor_role: user.role,
    action: 'EVENT_UPDATED',
    entity_type: 'EVENT',
    entity_id: event.id,
    details_json: JSON.stringify(updates),
  });

  res.json(enrichEventForOrganizer(event));
});

// DELETE /api/events/:id (Only allowed when zero tickets are sold or reserved)
router.delete('/:id', async (req: Request, res: Response) => {
  const user = await resolveRequestUser(req);
  if (!user) return res.status(401).json({ error: 'Unauthorized' });

  const event = db.getEventById(req.params.id);
  if (!event) return res.status(404).json({ error: 'Event not found' });

  const organizer = Array.from(db.organizers.values()).find((o) => o.user_id === user.id);
  if (user.role !== 'ADMIN' && event.organizer_id !== organizer?.id && event.organizer_id !== `org_${user.id}`) {
    return res.status(403).json({ error: 'You do not own this event' });
  }

  const eventTicketTypes = Array.from(db.ticketTypes.values()).filter((tt) => tt.event_id === event.id);
  const soldCount = eventTicketTypes.reduce((sum, tt) => sum + tt.quantity_sold, 0);
  const reservedCount = eventTicketTypes.reduce((sum, tt) => sum + tt.quantity_reserved, 0);
  const activeOrders = Array.from(db.orders.values()).filter(
    (o) => o.event_id === event.id && (o.status === 'PAID' || o.status === 'PENDING' || o.status === 'REFUNDED')
  );

  if (soldCount > 0 || reservedCount > 0 || activeOrders.length > 0) {
    return res.status(409).json({
      error: 'Cannot delete an event with sold tickets or active reservations. Set its status to Cancelled or Draft instead.',
    });
  }

  for (const tt of eventTicketTypes) {
    db.ticketTypes.delete(tt.id);
  }
  db.events.delete(event.id);

  db.addAuditLog({
    actor_id: user.id,
    actor_role: user.role,
    action: 'EVENT_DELETED',
    entity_type: 'EVENT',
    entity_id: event.id,
    details_json: JSON.stringify({ title: event.title }),
  });

  res.json({ deleted: true, id: event.id });
});

export default router;
