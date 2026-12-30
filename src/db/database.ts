import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// node:sqlite is shipped with the supported Node 22 runtime.  Its type
// declarations are not present in all @types/node releases yet.
// @ts-ignore
import { DatabaseSync } from 'node:sqlite';
import {
  AuditLog,
  Event,
  Order,
  OrderItem,
  OrganizerAnalytics,
  OrganizerProfile,
  Payment,
  PlatformAnalytics,
  Refund,
  SentEmail,
  Ticket,
  TicketType,
  User,
  WebhookEvent,
} from '../types';

/**
 * TicketWave durable SQLite storage engine. State is persisted on every write;
 * no sample records are loaded automatically.
 */
class PersistentMap<K, V> extends Map<K, V> {
  constructor(private readonly onChange: () => void) { super(); }
  override set(key: K, value: V) { const result = super.set(key, value); this.onChange(); return result; }
  override delete(key: K) { const result = super.delete(key); if (result) this.onChange(); return result; }
  override clear() { super.clear(); this.onChange(); }
}

class DatabaseEngine {
  public users: Map<string, User>;
  public userPasswords: Map<string, string>; // user_id -> password_hash
  public organizers: Map<string, OrganizerProfile>;
  public events: Map<string, Event>;
  public ticketTypes: Map<string, TicketType>;
  public orders: Map<string, Order>;
  public orderItems: Map<string, OrderItem[]>; // order_id -> OrderItem[]
  public tickets: Map<string, Ticket>;
  public payments: Map<string, Payment>;
  public refunds: Map<string, Refund>;
  public webhookEvents: Map<string, WebhookEvent>;
  public auditLogs: AuditLog[] = [];
  public sentEmails: SentEmail[] = [];
  public resetTokens: Map<string, { userId: string; token: string; expiresAt: number; used: boolean }> = new Map();

  // Locks for concurrency control
  private ticketLocks: Map<string, boolean> = new Map();
  private sqlite: any;
  private isRestoring = true;
  private persistenceBatchDepth = 0;

  constructor() {
    const configuredPath = process.env.DATABASE_URL || 'file:./data/ticketwave.db';
    if (!configuredPath.startsWith('file:')) {
      throw new Error('This deployment uses SQLite. DATABASE_URL must be a file: URL. Use a persistent mounted volume in production.');
    }
    const rawFilePath = configuredPath.slice('file:'.length);
    this.sqlite = this.openWritableDatabase(rawFilePath);
    this.sqlite.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; CREATE TABLE IF NOT EXISTS application_state (id INTEGER PRIMARY KEY CHECK (id = 1), payload TEXT NOT NULL, updated_at TEXT NOT NULL);');
    const persist = () => this.persist();
    this.users = new PersistentMap(persist);
    this.userPasswords = new PersistentMap(persist);
    this.organizers = new PersistentMap(persist);
    this.events = new PersistentMap(persist);
    this.ticketTypes = new PersistentMap(persist);
    this.orders = new PersistentMap(persist);
    this.orderItems = new PersistentMap(persist);
    this.tickets = new PersistentMap(persist);
    this.payments = new PersistentMap(persist);
    this.refunds = new PersistentMap(persist);
    this.webhookEvents = new PersistentMap(persist);
    this.restore();
    this.isRestoring = false;
  }

  private openWritableDatabase(rawFilePath: string) {
    const candidates: string[] = [path.resolve(process.cwd(), rawFilePath)];

    const entryScript = process.argv[1];
    if (entryScript && !path.isAbsolute(rawFilePath)) {
      const entryDir = path.dirname(path.resolve(entryScript));
      const projectRoot = path.basename(entryDir) === 'dist' ? path.dirname(entryDir) : entryDir;
      const projectCandidate = path.resolve(projectRoot, rawFilePath);
      if (!candidates.includes(projectCandidate)) {
        candidates.push(projectCandidate);
      }
    }

    const tmpCandidate = path.join(os.tmpdir(), 'ticketwave', path.basename(rawFilePath) || 'ticketwave.db');
    if (!candidates.includes(tmpCandidate)) {
      candidates.push(tmpCandidate);
    }

    let lastError: unknown;
    for (const candidate of candidates) {
      try {
        fs.mkdirSync(path.dirname(candidate), { recursive: true });
        return new DatabaseSync(candidate);
      } catch (err: any) {
        const code = err?.code;
        if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') {
          lastError = err;
          continue;
        }
        throw err;
      }
    }
    throw lastError;
  }

  private restore() {
    const row = this.sqlite.prepare('SELECT payload FROM application_state WHERE id = 1').get() as { payload: string } | undefined;
    if (!row) return;
    const state = JSON.parse(row.payload);
    const restoreMap = (map: Map<string, any>, entries: [string, any][] = []) => entries.forEach(([key, value]) => map.set(key, value));
    restoreMap(this.users, state.users); restoreMap(this.userPasswords, state.userPasswords); restoreMap(this.organizers, state.organizers);
    restoreMap(this.events, state.events); restoreMap(this.ticketTypes, state.ticketTypes); restoreMap(this.orders, state.orders);
    restoreMap(this.orderItems, state.orderItems); restoreMap(this.tickets, state.tickets); restoreMap(this.payments, state.payments);
    restoreMap(this.refunds, state.refunds); restoreMap(this.webhookEvents, state.webhookEvents);
    this.auditLogs = state.auditLogs || []; this.sentEmails = state.sentEmails || []; this.resetTokens = new Map(state.resetTokens || []);
  }

  private persist(force = false) {
    if (this.isRestoring || (this.persistenceBatchDepth > 0 && !force)) return;
    const state = {
      users: [...this.users], userPasswords: [...this.userPasswords], organizers: [...this.organizers], events: [...this.events],
      ticketTypes: [...this.ticketTypes], orders: [...this.orders], orderItems: [...this.orderItems], tickets: [...this.tickets],
      payments: [...this.payments], refunds: [...this.refunds], webhookEvents: [...this.webhookEvents], auditLogs: this.auditLogs,
      sentEmails: this.sentEmails, resetTokens: [...this.resetTokens],
    };
    this.sqlite.prepare('INSERT INTO application_state (id, payload, updated_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at').run(JSON.stringify(state), new Date().toISOString());
  }

  public persistState() { this.persist(); }

  // --- Transaction Runner ---
  public runInTransaction<T>(work: () => T): T {
    // Synchronous execution guarantees isolation in Node single-thread event loop
    return work();
  }

  // Development-only fixture helper. It is intentionally never called at startup.
  // Production data must be created through authenticated application flows.
  public seedInitialDataForDevelopment() {
    // 1. Users
    const adminPasswordHash = bcrypt.hashSync('Admin123!', 10);
    const orgPasswordHash = bcrypt.hashSync('Organizer123!', 10);
    const customerPasswordHash = bcrypt.hashSync('Customer123!', 10);

    const adminUser: User = {
      id: 'usr_admin_001',
      email: 'admin@ticketwave.app',
      name: 'System Admin',
      phone: '+2348011112222',
      role: 'ADMIN',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const orgUser: User = {
      id: 'usr_org_001',
      email: 'organizer@ticketwave.app',
      name: 'Adeoti Tech Summit Org',
      phone: '+2348033334444',
      role: 'ORGANIZER',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const customerUser: User = {
      id: 'usr_cust_001',
      email: 'customer@example.com',
      name: 'Chidi Okonkwo',
      phone: '+2348055556666',
      role: 'CUSTOMER',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    this.users.set(adminUser.id, adminUser);
    this.users.set(orgUser.id, orgUser);
    this.users.set(customerUser.id, customerUser);

    this.userPasswords.set(adminUser.id, adminPasswordHash);
    this.userPasswords.set(orgUser.id, orgPasswordHash);
    this.userPasswords.set(customerUser.id, customerPasswordHash);

    // 2. Organizer Profile
    const orgProfile: OrganizerProfile = {
      id: 'org_profile_001',
      user_id: orgUser.id,
      organization_name: 'TechWave Africa Summit',
      bio: 'Leading technology and developer conference host across West Africa.',
      website: 'https://techwave.africa',
      bank_name: 'Guaranty Trust Bank',
      account_number: '0123456789',
      account_name: 'TechWave Africa Ltd',
      is_verified: true,
      created_at: new Date().toISOString(),
    };
    this.organizers.set(orgProfile.id, orgProfile);

    // 3. Events
    const now = new Date();
    const futureDate1 = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
    const futureDate2 = new Date(now.getTime() + 15 * 24 * 60 * 60 * 1000);

    const event1: Event = {
      id: 'evt_tech_summit_2026',
      organizer_id: orgProfile.id,
      organizer_name: orgProfile.organization_name,
      title: 'Lagos Tech & AI Summit 2026',
      slug: 'lagos-tech-ai-summit-2026',
      description: 'The premier gathering of AI innovators, software engineers, founders, and investors in West Africa. 2 days of keynotes, workshops, networking, and exhibitions.',
      cover_image: '/images/tech-summit.jpg',
      location: 'Eko Convention Centre, Victoria Island',
      venue: 'Grand Ballroom & Expo Hall',
      city: 'Lagos',
      country: 'Nigeria',
      category: 'Technology & AI',
      start_date: futureDate1.toISOString(),
      end_date: futureDate2.toISOString(),
      status: 'PUBLISHED',
      is_published: true,
      ticket_sales_start: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString(),
      ticket_sales_end: futureDate1.toISOString(),
      max_capacity: 1000,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const event2: Event = {
      id: 'evt_afrobeats_fest',
      organizer_id: orgProfile.id,
      organizer_name: orgProfile.organization_name,
      title: 'Afrobeats Night Live Concert',
      slug: 'afrobeats-night-live-concert',
      description: 'An unforgettable evening of live music, performances by top artists, gourmet food stands, and high energy beats.',
      cover_image: '/images/afrobeats-night.jpg',
      location: 'Tafawa Balewa Square (TBS)',
      venue: 'Main Outdoor Arena',
      city: 'Lagos',
      country: 'Nigeria',
      category: 'Music & Concerts',
      start_date: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      end_date: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000 + 8 * 3600 * 1000).toISOString(),
      status: 'PUBLISHED',
      is_published: true,
      ticket_sales_start: new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000).toISOString(),
      ticket_sales_end: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      max_capacity: 3000,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    this.events.set(event1.id, event1);
    this.events.set(event2.id, event2);

    // 4. Ticket Types
    const tt1_regular: TicketType = {
      id: 'tt_regular_001',
      event_id: event1.id,
      name: 'Regular Pass',
      description: 'Full access to main stage keynotes, exhibition hall, and swag bag.',
      price_kobo: 500000, // ₦5,000
      currency: 'NGN',
      quantity_available: 500,
      quantity_reserved: 2,
      quantity_sold: 48,
      sales_start: event1.ticket_sales_start,
      sales_end: event1.ticket_sales_end,
      max_per_customer: 5,
      is_active: true,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const tt1_vip: TicketType = {
      id: 'tt_vip_001',
      event_id: event1.id,
      name: 'VIP Experience',
      description: 'VIP seating front-row, exclusive lounge networking, free lunch buffet, and speaker meet & greet.',
      price_kobo: 1500000, // ₦15,000
      currency: 'NGN',
      quantity_available: 100,
      quantity_reserved: 0,
      quantity_sold: 22,
      sales_start: event1.ticket_sales_start,
      sales_end: event1.ticket_sales_end,
      max_per_customer: 3,
      is_active: true,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const tt1_vvip: TicketType = {
      id: 'tt_vvip_001',
      event_id: event1.id,
      name: 'VVIP Executive Pass',
      description: 'Backstage pass, private 1-on-1 investor matchmaking, VIP table service, and luxury transport voucher.',
      price_kobo: 3000000, // ₦30,000
      currency: 'NGN',
      quantity_available: 20,
      quantity_reserved: 0,
      quantity_sold: 8,
      sales_start: event1.ticket_sales_start,
      sales_end: event1.ticket_sales_end,
      max_per_customer: 2,
      is_active: true,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const tt2_regular: TicketType = {
      id: 'tt_concert_reg',
      event_id: event2.id,
      name: 'General Admission',
      description: 'Access to main concert bowl and food courts.',
      price_kobo: 1000000, // ₦10,000
      currency: 'NGN',
      quantity_available: 2500,
      quantity_reserved: 0,
      quantity_sold: 150,
      sales_start: event2.ticket_sales_start,
      sales_end: event2.ticket_sales_end,
      max_per_customer: 10,
      is_active: true,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    this.ticketTypes.set(tt1_regular.id, tt1_regular);
    this.ticketTypes.set(tt1_vip.id, tt1_vip);
    this.ticketTypes.set(tt1_vvip.id, tt1_vvip);
    this.ticketTypes.set(tt2_regular.id, tt2_regular);

    // 5. Seed Order & Paid Tickets for Customer demo
    const sampleOrderId = 'ord_demo_1001';
    const sampleRef = 'TW-PAY-882910394';
    const sampleOrder: Order = {
      id: sampleOrderId,
      customer_id: customerUser.id,
      customer_name: customerUser.name,
      customer_email: customerUser.email,
      customer_phone: customerUser.phone,
      event_id: event1.id,
      event_title: event1.title,
      currency: 'NGN',
      subtotal_kobo: 2000000, // ₦20,000 (1 VIP + 1 Regular)
      platform_fee_kobo: 100000, // ₦1,000 (5%)
      processing_fee_kobo: 30000, // ₦300
      total_kobo: 2130000, // ₦21,300
      status: 'PAID',
      payment_reference: sampleRef,
      expires_at: new Date(now.getTime() + 15 * 60 * 1000).toISOString(),
      created_at: new Date(now.getTime() - 2 * 3600 * 1000).toISOString(),
      updated_at: new Date(now.getTime() - 2 * 3600 * 1000).toISOString(),
    };
    this.orders.set(sampleOrder.id, sampleOrder);

    const sampleOrderItems: OrderItem[] = [
      {
        id: 'item_001',
        order_id: sampleOrder.id,
        ticket_type_id: tt1_regular.id,
        ticket_type_name: tt1_regular.name,
        quantity: 1,
        unit_price_kobo: 500000,
        subtotal_kobo: 500000,
      },
      {
        id: 'item_002',
        order_id: sampleOrder.id,
        ticket_type_id: tt1_vip.id,
        ticket_type_name: tt1_vip.name,
        quantity: 1,
        unit_price_kobo: 1500000,
        subtotal_kobo: 1500000,
      },
    ];
    this.orderItems.set(sampleOrder.id, sampleOrderItems);

    const ticket1: Ticket = {
      id: 'tkt_001',
      ticket_number: 'TKT-2026-REG-99128',
      order_id: sampleOrder.id,
      event_id: event1.id,
      event_title: event1.title,
      event_date: event1.start_date,
      event_venue: event1.venue,
      ticket_type_id: tt1_regular.id,
      ticket_type_name: tt1_regular.name,
      customer_id: customerUser.id,
      customer_name: customerUser.name,
      customer_email: customerUser.email,
      qr_code_hash: crypto.createHash('sha256').update('TKT-2026-REG-99128_SECRET').digest('hex'),
      status: 'VALID',
      created_at: sampleOrder.created_at,
    };

    const ticket2: Ticket = {
      id: 'tkt_002',
      ticket_number: 'TKT-2026-VIP-99129',
      order_id: sampleOrder.id,
      event_id: event1.id,
      event_title: event1.title,
      event_date: event1.start_date,
      event_venue: event1.venue,
      ticket_type_id: tt1_vip.id,
      ticket_type_name: tt1_vip.name,
      customer_id: customerUser.id,
      customer_name: customerUser.name,
      customer_email: customerUser.email,
      qr_code_hash: crypto.createHash('sha256').update('TKT-2026-VIP-99129_SECRET').digest('hex'),
      status: 'VALID',
      created_at: sampleOrder.created_at,
    };

    this.tickets.set(ticket1.id, ticket1);
    this.tickets.set(ticket2.id, ticket2);

    const payment: Payment = {
      id: 'pay_001',
      order_id: sampleOrder.id,
      amount_kobo: sampleOrder.total_kobo,
      currency: 'NGN',
      provider: 'paystack',
      provider_reference: sampleRef,
      status: 'SUCCESSFUL',
      created_at: sampleOrder.created_at,
      updated_at: sampleOrder.created_at,
    };
    this.payments.set(payment.id, payment);

    this.addAuditLog({
      actor_id: 'SYSTEM',
      actor_role: 'SYSTEM',
      action: 'DATABASE_SEEDED',
      entity_type: 'SYSTEM',
      entity_id: 'SEED',
      details_json: JSON.stringify({ message: 'Database initialized with seed data' }),
    });
  }

  // --- Audit Log ---
  public addAuditLog(log: Omit<AuditLog, 'id' | 'created_at'>): AuditLog {
    const entry: AuditLog = {
      id: `audit_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      ...log,
      created_at: new Date().toISOString(),
    };
    this.auditLogs.unshift(entry);
    this.persist();
    return entry;
  }

  // --- User Queries ---
  public getUserByEmail(email: string): User | undefined {
    for (const u of this.users.values()) {
      if (u.email.toLowerCase() === email.toLowerCase()) return u;
    }
    return undefined;
  }

  public getUserByPhone(phone: string): User | undefined {
    for (const u of this.users.values()) {
      if (u.phone === phone) return u;
    }
    return undefined;
  }

  public getUserById(id: string): User | undefined {
    return this.users.get(id);
  }

  public createUser(user: Omit<User, 'id' | 'created_at' | 'updated_at'>, passwordHash: string): User {
    const id = `usr_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();
    const newUser: User = {
      ...user,
      id,
      created_at: now,
      updated_at: now,
    };
    this.users.set(id, newUser);
    this.userPasswords.set(id, passwordHash);

    // Auto-create organizer profile if role is ORGANIZER
    if (user.role === 'ORGANIZER') {
      const orgProfile: OrganizerProfile = {
        id: `org_${id}`,
        user_id: id,
        organization_name: `${user.name} Events`,
        is_verified: false,
        created_at: now,
      };
      this.organizers.set(orgProfile.id, orgProfile);
    }

    return newUser;
  }

  public createPasswordResetToken(userId: string): string {
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = Date.now() + 60 * 60 * 1000; // 1 hour
    this.resetTokens.set(token, { userId, token, expiresAt, used: false });
    this.persist();
    return token;
  }

  public verifyPasswordResetToken(token: string): string | null {
    const record = this.resetTokens.get(token);
    if (!record) return null;
    if (record.used || Date.now() > record.expiresAt) return null;
    return record.userId;
  }

  public resetUserPassword(token: string, newPasswordHash: string): boolean {
    const userId = this.verifyPasswordResetToken(token);
    if (!userId) return false;

    this.userPasswords.set(userId, newPasswordHash);
    const record = this.resetTokens.get(token);
    if (record) {
      record.used = true;
    }
    this.persist();
    return true;
  }

  // --- Event Queries ---
  public getEventBySlug(slug: string): Event | undefined {
    for (const e of this.events.values()) {
      if (e.slug === slug) return e;
    }
    return undefined;
  }

  public getEventById(id: string): Event | undefined {
    return this.events.get(id);
  }

  public getAllEvents(filter?: { publishedOnly?: boolean; category?: string; search?: string }): Event[] {
    let result = Array.from(this.events.values());
    if (filter?.publishedOnly) {
      result = result.filter((e) => e.is_published && e.status === 'PUBLISHED');
    }
    if (filter?.category && filter.category !== 'All') {
      result = result.filter((e) => e.category.toLowerCase() === filter.category!.toLowerCase());
    }
    if (filter?.search) {
      const q = filter.search.toLowerCase();
      result = result.filter((e) => e.title.toLowerCase().includes(q) || e.city.toLowerCase().includes(q) || e.description.toLowerCase().includes(q));
    }
    return result.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }

  // --- Ticket Type Reserve & Lock Engine ---
  public reserveTicketInventory(ticketTypeId: string, quantity: number): boolean {
    const lockKey = `tt_lock_${ticketTypeId}`;
    if (this.ticketLocks.get(lockKey)) {
      throw new Error(`Inventory lock contention for ticket type ${ticketTypeId}. Please retry.`);
    }

    this.ticketLocks.set(lockKey, true);
    try {
      const tt = this.ticketTypes.get(ticketTypeId);
      if (!tt) throw new Error(`Ticket type ${ticketTypeId} not found`);

      const availableToReserve = tt.quantity_available - tt.quantity_reserved - tt.quantity_sold;
      if (availableToReserve < quantity) {
        return false; // Insufficient stock
      }

      tt.quantity_reserved += quantity;
      tt.updated_at = new Date().toISOString();
      this.ticketTypes.set(tt.id, tt);
      return true;
    } finally {
      this.ticketLocks.delete(lockKey);
    }
  }

  public releaseTicketReservation(ticketTypeId: string, quantity: number) {
    const tt = this.ticketTypes.get(ticketTypeId);
    if (tt) {
      tt.quantity_reserved = Math.max(0, tt.quantity_reserved - quantity);
      tt.updated_at = new Date().toISOString();
      this.ticketTypes.set(tt.id, tt);
    }
  }

  public finalizeTicketSale(ticketTypeId: string, quantity: number) {
    const tt = this.ticketTypes.get(ticketTypeId);
    if (tt) {
      tt.quantity_reserved = Math.max(0, tt.quantity_reserved - quantity);
      tt.quantity_sold += quantity;
      tt.updated_at = new Date().toISOString();
      this.ticketTypes.set(tt.id, tt);
    }
  }

  /**
   * Atomically records an issued ticket and consumes its reserved inventory.
   * Both changes are stored in the same SQLite transaction.
   */
  public persistEventWithTicketTypes(event: Event, ticketTypes: TicketType[]): void {
    if (this.events.has(event.id) || ticketTypes.some((type) => this.ticketTypes.has(type.id))) {
      throw new Error('Event or ticket type already exists');
    }
    if (ticketTypes.some((type) => type.event_id !== event.id)) {
      throw new Error('Every ticket type must belong to the event being created');
    }

    this.sqlite.exec('BEGIN IMMEDIATE');
    this.persistenceBatchDepth += 1;
    try {
      this.events.set(event.id, event);
      for (const type of ticketTypes) this.ticketTypes.set(type.id, type);
      this.persist(true);
      this.sqlite.exec('COMMIT');
    } catch (error) {
      try { this.sqlite.exec('ROLLBACK'); } catch { /* transaction may already be closed */ }
      Map.prototype.delete.call(this.events, event.id);
      for (const type of ticketTypes) Map.prototype.delete.call(this.ticketTypes, type.id);
      throw error;
    } finally {
      this.persistenceBatchDepth -= 1;
    }
  }

  public persistTicketAndFinalizeSale(ticket: Ticket): void {
    if (this.tickets.has(ticket.id)) {
      throw new Error(`Ticket ${ticket.id} already exists`);
    }
    const currentType = this.ticketTypes.get(ticket.ticket_type_id);
    if (!currentType) {
      throw new Error(`Ticket type ${ticket.ticket_type_id} not found`);
    }

    const previousType: TicketType = { ...currentType };
    this.sqlite.exec('BEGIN IMMEDIATE');
    this.persistenceBatchDepth += 1;
    try {
      const updatedType: TicketType = {
        ...currentType,
        quantity_reserved: Math.max(0, currentType.quantity_reserved - 1),
        quantity_sold: currentType.quantity_sold + 1,
        updated_at: new Date().toISOString(),
      };
      this.ticketTypes.set(ticket.ticket_type_id, updatedType);
      this.tickets.set(ticket.id, ticket);
      this.persist(true);
      this.sqlite.exec('COMMIT');
    } catch (error) {
      try { this.sqlite.exec('ROLLBACK'); } catch { /* transaction may already be closed */ }
      Map.prototype.delete.call(this.tickets, ticket.id);
      Map.prototype.set.call(this.ticketTypes, ticket.ticket_type_id, previousType);
      throw error;
    } finally {
      this.persistenceBatchDepth -= 1;
    }
  }

  public persistTicketCheckIn(ticket: Ticket, audit: Omit<AuditLog, 'id' | 'created_at'>): void {
    const currentTicket = this.tickets.get(ticket.id);
    if (!currentTicket || currentTicket.status !== 'VALID') {
      throw new Error('Ticket is no longer eligible for check-in');
    }

    const previousTicket: Ticket = { ...currentTicket };
    const auditEntry: AuditLog = {
      id: `audit_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      ...audit,
      created_at: new Date().toISOString(),
    };

    this.sqlite.exec('BEGIN IMMEDIATE');
    this.persistenceBatchDepth += 1;
    try {
      this.tickets.set(ticket.id, ticket);
      this.auditLogs.unshift(auditEntry);
      this.persist(true);
      this.sqlite.exec('COMMIT');
    } catch (error) {
      try { this.sqlite.exec('ROLLBACK'); } catch { /* transaction may already be closed */ }
      Map.prototype.set.call(this.tickets, ticket.id, previousTicket);
      const auditIndex = this.auditLogs.indexOf(auditEntry);
      if (auditIndex >= 0) this.auditLogs.splice(auditIndex, 1);
      throw error;
    } finally {
      this.persistenceBatchDepth -= 1;
    }
  }

  // --- Order Queries ---
  public getOrderById(id: string): Order | undefined {
    const ord = this.orders.get(id);
    if (!ord) return undefined;
    const items = this.orderItems.get(id) || [];
    const tktList = Array.from(this.tickets.values()).filter((t) => t.order_id === id);
    return { ...ord, items, tickets: tktList };
  }

  public getOrderByReference(reference: string): Order | undefined {
    for (const ord of this.orders.values()) {
      if (ord.payment_reference === reference) {
        return this.getOrderById(ord.id);
      }
    }
    return undefined;
  }

  // --- Expire Pending Orders Runner ---
  public expirePendingOrders(): number {
    const now = new Date();
    let expiredCount = 0;

    for (const ord of this.orders.values()) {
      if (ord.status === 'PENDING' && new Date(ord.expires_at) < now) {
        ord.status = 'EXPIRED';
        ord.updated_at = now.toISOString();
        this.orders.set(ord.id, ord);

        // Release reserved inventory
        const items = this.orderItems.get(ord.id) || [];
        for (const item of items) {
          this.releaseTicketReservation(item.ticket_type_id, item.quantity);
        }

        this.addAuditLog({
          actor_id: 'CRON_JOB',
          actor_role: 'SYSTEM',
          action: 'ORDER_EXPIRED',
          entity_type: 'ORDER',
          entity_id: ord.id,
          details_json: JSON.stringify({ reference: ord.payment_reference, releasedItems: items.length }),
        });

        expiredCount++;
      }
    }
    return expiredCount;
  }

  // --- Analytics Queries ---
  public getOrganizerAnalytics(organizerId: string): OrganizerAnalytics {
    const orgEvents = Array.from(this.events.values()).filter((e) => e.organizer_id === organizerId);
    const orgEventIds = new Set(orgEvents.map((e) => e.id));

    let totalRevenue = 0;
    let ticketsSold = 0;
    let ticketsRemaining = 0;
    let totalOrders = 0;
    let scannedAttendees = 0;
    let totalRefunds = 0;

    const orgOrders: Order[] = [];
    const salesByDateMap = new Map<string, { revenue: number; tickets: number }>();

    for (const tt of this.ticketTypes.values()) {
      if (orgEventIds.has(tt.event_id)) {
        ticketsSold += tt.quantity_sold;
        ticketsRemaining += Math.max(0, tt.quantity_available - tt.quantity_sold - tt.quantity_reserved);
      }
    }

    for (const ord of this.orders.values()) {
      if (orgEventIds.has(ord.event_id)) {
        totalOrders++;
        orgOrders.push(ord);

        if (ord.status === 'PAID') {
          totalRevenue += ord.subtotal_kobo; // Organizer revenue before platform fees
          const dateStr = new Date(ord.created_at).toISOString().split('T')[0];
          const prev = salesByDateMap.get(dateStr) || { revenue: 0, tickets: 0 };
          const items = this.orderItems.get(ord.id) || [];
          const totalOrderTickets = items.reduce((sum, item) => sum + item.quantity, 0);
          salesByDateMap.set(dateStr, {
            revenue: prev.revenue + ord.subtotal_kobo,
            tickets: prev.tickets + totalOrderTickets,
          });
        } else if (ord.status === 'REFUNDED') {
          totalRefunds += ord.subtotal_kobo;
        }
      }
    }

    for (const tkt of this.tickets.values()) {
      if (orgEventIds.has(tkt.event_id) && tkt.status === 'USED') {
        scannedAttendees++;
      }
    }

    const conversionRate = totalOrders > 0 ? Number(((orgOrders.filter((o) => o.status === 'PAID').length / totalOrders) * 100).toFixed(1)) : 0;

    const ticketTypeSalesList = Array.from(this.ticketTypes.values())
      .filter((tt) => orgEventIds.has(tt.event_id))
      .map((tt) => ({
        name: tt.name,
        sold: tt.quantity_sold,
        available: tt.quantity_available,
        revenue_kobo: tt.quantity_sold * tt.price_kobo,
      }));

    const salesOverTime = Array.from(salesByDateMap.entries())
      .map(([date, data]) => ({ date, revenue_kobo: data.revenue, tickets: data.tickets }))
      .sort((a, b) => a.date.localeCompare(b.date));

    return {
      total_revenue_kobo: totalRevenue,
      tickets_sold: ticketsSold,
      tickets_remaining: ticketsRemaining,
      total_orders: totalOrders,
      total_attendees_scanned: scannedAttendees,
      total_refunds_kobo: totalRefunds,
      conversion_rate: conversionRate,
      recent_transactions: orgOrders.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()).slice(0, 10),
      ticket_type_sales: ticketTypeSalesList,
      sales_over_time: salesOverTime,
    };
  }

  public getPlatformAnalytics(): PlatformAnalytics {
    let totalPlatformRevenue = 0;
    let totalGrossVolume = 0;
    let totalTicketsSold = 0;
    let totalRefunds = 0;

    for (const ord of this.orders.values()) {
      if (ord.status === 'PAID') {
        totalPlatformRevenue += ord.platform_fee_kobo;
        totalGrossVolume += ord.total_kobo;
      } else if (ord.status === 'REFUNDED') {
        totalRefunds += ord.total_kobo;
      }
    }

    for (const tt of this.ticketTypes.values()) {
      totalTicketsSold += tt.quantity_sold;
    }

    return {
      total_platform_revenue_kobo: totalPlatformRevenue,
      total_gross_volume_kobo: totalGrossVolume,
      total_organizers: this.organizers.size,
      total_events: this.events.size,
      total_tickets_sold: totalTicketsSold,
      total_refunds_processed: totalRefunds,
      webhooks_processed: Array.from(this.webhookEvents.values()).filter((w) => w.processing_status === 'PROCESSED').length,
    };
  }
}

export const db = new DatabaseEngine();
