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

  if (!title || !description || !venue || !location || !city || !country || !category || !start_date || !end_date || !Array.isArray(ticket_types) || !ticket_types.length) {
    return res.status(400).json({ error: 'title, description, location, venue, city, country, category, dates, and at least one ticket type are required' });
  }
  if (Number.isNaN(Date.parse(start_date)) || Number.isNaN(Date.parse(end_date)) || new Date(end_date) <= new Date(start_date)) return res.status(400).json({ error: 'Event dates must be valid and end_date must be after start_date' });
  if (ticket_types.some((tt: any) => !tt?.name || !Number.isFinite(Number(tt.price)) || Number(tt.price) < 0 || !Number.isInteger(Number(tt.quantity)) || Number(tt.quantity) < 1)) {
    return res.status(400).json({ error: 'Each ticket type requires a name, non-negative price, and positive integer quantity' });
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
    title,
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
    max_capacity: max_capacity || 500,
    created_at: now,
    updated_at: now,
  };

  db.events.set(newEvent.id, newEvent);

  // Process ticket types
  const createdTicketTypes: TicketType[] = [];
  if (Array.isArray(ticket_types) && ticket_types.length > 0) {
    for (const tt of ticket_types) {
      const priceNaira = Number(tt.price);
      const priceKobo = Math.round(priceNaira * 100);

      const newTt: TicketType = {
        id: `tt_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        event_id: eventId,
        name: tt.name || 'General Admission',
        description: tt.description || '',
        price_kobo: priceKobo,
        currency: 'NGN',
        quantity_available: Number(tt.quantity) || 100,
        quantity_reserved: 0,
        quantity_sold: 0,
        sales_start: now,
        sales_end: start_date,
        max_per_customer: Number(tt.max_per_customer) || 5,
        is_active: true,
        created_at: now,
        updated_at: now,
      };

      db.ticketTypes.set(newTt.id, newTt);
      createdTicketTypes.push(newTt);
    }
  }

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

  if (updates.status !== undefined) {
    if (!VALID_EVENT_STATUSES.includes(updates.status)) {
      return res.status(400).json({ error: `Invalid status. Must be one of: ${VALID_EVENT_STATUSES.join(', ')}` });
    }
    updates.is_published = updates.status === 'PUBLISHED';
  } else if (updates.is_published !== undefined) {
    updates.is_published = Boolean(updates.is_published);
    updates.status = updates.is_published ? 'PUBLISHED' : 'DRAFT';
  }

  const nextStart = updates.start_date ?? event.start_date;
  const nextEnd = updates.end_date ?? event.end_date;
  if (updates.start_date !== undefined || updates.end_date !== undefined) {
    if (Number.isNaN(Date.parse(nextStart)) || Number.isNaN(Date.parse(nextEnd)) || new Date(nextEnd) <= new Date(nextStart)) {
      return res.status(400).json({ error: 'Event dates must be valid and end_date must be after start_date' });
    }
  }

  if (updates.max_capacity !== undefined) {
    const cap = Number(updates.max_capacity);
    if (!Number.isInteger(cap) || cap < 1) {
      return res.status(400).json({ error: 'max_capacity must be a positive whole number' });
    }
    updates.max_capacity = cap;
  }

  if (updates.title !== undefined && String(updates.title).trim().length < 2) {
    return res.status(400).json({ error: 'Event title must be at least 2 characters' });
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
