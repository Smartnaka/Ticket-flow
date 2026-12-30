import { Request, Response, Router } from 'express';
import { db } from '../db/database';
import { resolveRequestUser } from '../middleware/appAuth';

const router = Router();

// GET /api/analytics/organizer
router.get('/organizer', async (req: Request, res: Response) => {
  const user = await resolveRequestUser(req);
  if (!user) return res.status(401).json({ error: 'Unauthorized' });
  if (user.role !== 'ORGANIZER' && user.role !== 'ADMIN') {
    return res.status(403).json({ error: 'Organizer permission required' });
  }

  const organizerProfile = Array.from(db.organizers.values()).find((o) => o.user_id === user.id);
  if (!organizerProfile && user.role !== 'ADMIN') {
    return res.json({
      total_revenue_kobo: 0,
      tickets_sold: 0,
      tickets_remaining: 0,
      total_orders: 0,
      total_attendees_scanned: 0,
      total_refunds_kobo: 0,
      conversion_rate: 0,
      recent_transactions: [],
      ticket_type_sales: [],
      sales_over_time: [],
    });
  }
  const organizerId = organizerProfile?.id;

  const analytics = db.getOrganizerAnalytics(organizerId || '');
  res.json(analytics);
});

// GET /api/analytics/admin
router.get('/admin', async (req: Request, res: Response) => {
  const user = await resolveRequestUser(req);
  if (!user) return res.status(401).json({ error: 'Unauthorized' });
  if (user.role !== 'ADMIN') {
    return res.status(403).json({ error: 'Admin permission required' });
  }

  const analytics = db.getPlatformAnalytics();
  res.json(analytics);
});

// GET /api/audit-logs
router.get('/audit-logs', async (req: Request, res: Response) => {
  const user = await resolveRequestUser(req);
  if (!user) return res.status(401).json({ error: 'Unauthorized' });
  if (user.role !== 'ADMIN') {
    return res.status(403).json({ error: 'Admin permission required' });
  }

  res.json(db.auditLogs);
});

// GET /api/webhook-logs
router.get('/webhook-logs', async (req: Request, res: Response) => {
  const user = await resolveRequestUser(req);
  if (!user) return res.status(401).json({ error: 'Unauthorized' });
  if (user.role !== 'ADMIN') {
    return res.status(403).json({ error: 'Admin permission required' });
  }

  res.json(Array.from(db.webhookEvents.values()));
});

// GET /api/sent-emails
router.get('/sent-emails', async (req: Request, res: Response) => {
  const user = await resolveRequestUser(req);
  if (!user) return res.status(401).json({ error: 'Unauthorized' });
  if (user.role !== 'ADMIN') {
    return res.status(403).json({ error: 'Admin permission required' });
  }

  res.json(db.sentEmails);
});

export default router;
