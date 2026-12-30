import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, firestoreDb, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  EDITORIAL_COVER_OPTIONS,
  EventCategory,
  FsAuditLog,
  FsEvent,
  FsEventStatus,
  FsOrder,
  FsOrganizerProfile,
  FsTicket,
  FsTicketType,
  FsUserProfile,
} from '../types/firestore';

function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).replace(/[^a-z0-9]/g, '').slice(0, 8);
  return `${prefix}_${Date.now()}_${rand || '01'}`;
}

export function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 140) || 'event'
  );
}

export function sanitizeImageUrl(url: string): string {
  const trimmed = (url || '').trim();
  if (!trimmed) return EDITORIAL_COVER_OPTIONS[0].url;
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/src/assets/images/')
  ) {
    return trimmed.slice(0, 500);
  }
  return EDITORIAL_COVER_OPTIONS[0].url;
}

export function formatNaira(kobo: number): string {
  if (!kobo || kobo <= 0) return 'Free';
  return `₦${Math.round(kobo / 100).toLocaleString('en-NG')}`;
}

export function csvCell(value: unknown): string {
  const str = String(value ?? '');
  // Guard against spreadsheet formula injection
  const guarded = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${guarded.replace(/"/g, '""')}"`;
}

export function generateHash(input: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  const full = `${input}_${Date.now()}_${Math.random().toString(36)}`;
  for (let i = 0; i < full.length; i++) {
    const ch = full.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  const partA = (h1 >>> 0).toString(16).padStart(8, '0');
  const partB = (h2 >>> 0).toString(16).padStart(8, '0');
  const partC = Math.random().toString(16).slice(2, 10).padEnd(8, '0');
  const partD = Date.now().toString(16).padStart(12, '0');
  return `${partA}${partB}${partC}${partD}`;
}

export async function logAuditAction(params: {
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;
  const id = makeSafeId('log');
  const path = `audit_logs/${id}`;
  try {
    await setDoc(doc(firestoreDb, 'audit_logs', id), {
      id,
      actorUid: user.uid,
      actorEmail: (user.email || '').slice(0, 254),
      action: params.action.slice(0, 80),
      entityType: params.entityType.slice(0, 60),
      entityId: params.entityId.slice(0, 128),
      summary: params.summary.slice(0, 500),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking audit log write
  }
}

export async function ensureUserProfile(): Promise<FsUserProfile | null> {
  const user = auth.currentUser;
  if (!user || !user.email) return null;
  const path = `users/${user.uid}`;
  try {
    const ref = doc(firestoreDb, 'users', user.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as FsUserProfile;
    }
    const profile: FsUserProfile = {
      uid: user.uid,
      email: user.email,
      displayName: (user.displayName || user.email.split('@')[0] || 'Member').slice(0, 120),
      phone: (user.phoneNumber || '').slice(0, 40),
      role: 'CUSTOMER',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, profile);
    return profile;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function ensureOrganizerProfile(orgName?: string): Promise<FsOrganizerProfile | null> {
  const user = auth.currentUser;
  if (!user) return null;
  const path = `organizer_profiles/${user.uid}`;
  try {
    const ref = doc(firestoreDb, 'organizer_profiles', user.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) return snap.data() as FsOrganizerProfile;
    const profile: FsOrganizerProfile = {
      uid: user.uid,
      organizationName: (orgName || `${user.displayName || 'Curator'} Events`).slice(0, 140),
      bio: 'Independent event host on TicketWave.',
      website: '',
      isVerified: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, profile);
    return profile;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function fetchPublishedEvents(limitCount = 30): Promise<FsEvent[]> {
  try {
    const q = query(
      collection(firestoreDb, 'events'),
      where('status', '==', 'PUBLISHED'),
      limit(limitCount)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as FsEvent);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'events');
  }
}

export async function fetchOrganizerEvents(organizerUid: string): Promise<FsEvent[]> {
  try {
    const q = query(
      collection(firestoreDb, 'events'),
      where('organizerUid', '==', organizerUid),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as FsEvent);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'events');
  }
}

export async function fetchAllEventsForAdmin(): Promise<FsEvent[]> {
  try {
    const q = query(collection(firestoreDb, 'events'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as FsEvent);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'events');
  }
}

export async function fetchEventWithTiers(eventId: string): Promise<FsEvent | null> {
  try {
    const evtSnap = await getDoc(doc(firestoreDb, 'events', eventId));
    if (!evtSnap.exists()) return null;
    const event = evtSnap.data() as FsEvent;
    const tiersSnap = await getDocs(
      query(collection(firestoreDb, 'events', eventId, 'ticketTypes'), limit(20))
    );
    event.ticketTypes = tiersSnap.docs.map((d) => d.data() as FsTicketType);
    return event;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `events/${eventId}`);
  }
}

export interface EventFormPayload {
  title: string;
  description: string;
  coverImage: string;
  venue: string;
  city: string;
  country: string;
  category: EventCategory;
  startDate: string;
  endDate: string;
  status: FsEventStatus;
  maxCapacity: number;
  organizerName?: string;
  ticketTypes: Array<{
    id?: string;
    name: string;
    description: string;
    priceNaira: number;
    quantityAvailable: number;
    maxPerCustomer: number;
    isActive?: boolean;
  }>;
}

export async function createEventInFirestore(payload: EventFormPayload): Promise<FsEvent> {
  const user = auth.currentUser;
  if (!user) throw new Error('You must be signed in to create an event.');

  const orgProfile = await ensureOrganizerProfile(payload.organizerName);
  const eventId = makeSafeId('evt');
  const cleanTiers = payload.ticketTypes.filter((t) => t.name.trim().length > 0);
  if (cleanTiers.length === 0) {
    throw new Error('Add at least one ticket tier.');
  }

  const minPriceKobo = Math.min(...cleanTiers.map((t) => Math.max(0, Math.round(Number(t.priceNaira || 0) * 100))));
  const totalCapacity = Math.max(
    1,
    Math.min(1000000, Math.floor(Number(payload.maxCapacity) || cleanTiers.reduce((s, t) => s + Number(t.quantityAvailable || 0), 0)))
  );

  const eventData: FsEvent = {
    id: eventId,
    organizerUid: user.uid,
    organizerName: (payload.organizerName || orgProfile?.organizationName || user.displayName || 'Host').slice(0, 140),
    title: payload.title.trim().slice(0, 160),
    slug: `${slugify(payload.title)}-${eventId.slice(-4)}`,
    description: payload.description.trim().slice(0, 3000),
    coverImage: sanitizeImageUrl(payload.coverImage),
    venue: payload.venue.trim().slice(0, 180),
    city: payload.city.trim().slice(0, 100),
    country: (payload.country.trim() || 'Nigeria').slice(0, 100),
    category: payload.category,
    startDate: payload.startDate,
    endDate: payload.endDate,
    status: payload.status,
    maxCapacity: totalCapacity,
    minPriceKobo,
    totalSold: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(firestoreDb);
    batch.set(doc(firestoreDb, 'events', eventId), eventData);

    for (const tier of cleanTiers) {
      const tierId = makeSafeId('tt');
      const tierData: FsTicketType = {
        id: tierId,
        eventId,
        organizerUid: user.uid,
        name: tier.name.trim().slice(0, 100),
        description: (tier.description || '').trim().slice(0, 400),
        priceKobo: Math.max(0, Math.round(Number(tier.priceNaira || 0) * 100)),
        currency: 'NGN',
        quantityAvailable: Math.max(1, Math.min(1000000, Math.floor(Number(tier.quantityAvailable) || 50))),
        quantitySold: 0,
        maxPerCustomer: Math.max(1, Math.min(50, Math.floor(Number(tier.maxPerCustomer) || 5))),
        isActive: tier.isActive !== false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      batch.set(doc(firestoreDb, 'events', eventId, 'ticketTypes', tierId), tierData);
    }

    await batch.commit();
    await logAuditAction({
      action: 'EVENT_CREATED',
      entityType: 'EVENT',
      entityId: eventId,
      summary: `Created event "${eventData.title}" (${eventData.status})`,
    });
    return eventData;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `events/${eventId}`);
  }
}

export async function updateEventInFirestore(
  eventId: string,
  payload: EventFormPayload,
  existingTiers: FsTicketType[]
): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in required.');

  const cleanTiers = payload.ticketTypes.filter((t) => t.name.trim().length > 0);
  const minPriceKobo =
    cleanTiers.length > 0
      ? Math.min(...cleanTiers.map((t) => Math.max(0, Math.round(Number(t.priceNaira || 0) * 100))))
      : 0;

  try {
    const batch = writeBatch(firestoreDb);
    batch.update(doc(firestoreDb, 'events', eventId), {
      title: payload.title.trim().slice(0, 160),
      slug: `${slugify(payload.title)}-${eventId.slice(-4)}`,
      description: payload.description.trim().slice(0, 3000),
      coverImage: sanitizeImageUrl(payload.coverImage),
      venue: payload.venue.trim().slice(0, 180),
      city: payload.city.trim().slice(0, 100),
      country: (payload.country.trim() || 'Nigeria').slice(0, 100),
      category: payload.category,
      startDate: payload.startDate,
      endDate: payload.endDate,
      status: payload.status,
      maxCapacity: Math.max(1, Math.min(1000000, Math.floor(Number(payload.maxCapacity) || 200))),
      minPriceKobo,
      updatedAt: serverTimestamp(),
    });

    const existingMap = new Map(existingTiers.map((t) => [t.id, t]));
    for (const tier of cleanTiers) {
      if (tier.id && existingMap.has(tier.id)) {
        const old = existingMap.get(tier.id)!;
        const nextQty = Math.max(old.quantitySold, Math.floor(Number(tier.quantityAvailable) || old.quantityAvailable));
        batch.update(doc(firestoreDb, 'events', eventId, 'ticketTypes', tier.id), {
          name: tier.name.trim().slice(0, 100),
          description: (tier.description || '').trim().slice(0, 400),
          priceKobo: Math.max(0, Math.round(Number(tier.priceNaira || 0) * 100)),
          quantityAvailable: Math.min(1000000, Math.max(1, nextQty)),
          maxPerCustomer: Math.max(1, Math.min(50, Math.floor(Number(tier.maxPerCustomer) || 5))),
          isActive: tier.isActive !== false,
          updatedAt: serverTimestamp(),
        });
      } else {
        const tierId = makeSafeId('tt');
        batch.set(doc(firestoreDb, 'events', eventId, 'ticketTypes', tierId), {
          id: tierId,
          eventId,
          organizerUid: user.uid,
          name: tier.name.trim().slice(0, 100),
          description: (tier.description || '').trim().slice(0, 400),
          priceKobo: Math.max(0, Math.round(Number(tier.priceNaira || 0) * 100)),
          currency: 'NGN',
          quantityAvailable: Math.max(1, Math.min(1000000, Math.floor(Number(tier.quantityAvailable) || 50))),
          quantitySold: 0,
          maxPerCustomer: Math.max(1, Math.min(50, Math.floor(Number(tier.maxPerCustomer) || 5))),
          isActive: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
    await logAuditAction({
      action: 'EVENT_UPDATED',
      entityType: 'EVENT',
      entityId: eventId,
      summary: `Updated event "${payload.title}" (${payload.status})`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `events/${eventId}`);
  }
}

export async function updateEventStatus(eventId: string, status: FsEventStatus, title: string): Promise<void> {
  try {
    await updateDoc(doc(firestoreDb, 'events', eventId), {
      status,
      updatedAt: serverTimestamp(),
    });
    await logAuditAction({
      action: 'EVENT_STATUS_CHANGED',
      entityType: 'EVENT',
      entityId: eventId,
      summary: `Changed "${title}" status to ${status}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `events/${eventId}`);
  }
}

export async function deleteDraftEvent(eventId: string): Promise<void> {
  try {
    await deleteDoc(doc(firestoreDb, 'events', eventId));
    await logAuditAction({
      action: 'EVENT_DELETED',
      entityType: 'EVENT',
      entityId: eventId,
      summary: `Deleted event ${eventId}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `events/${eventId}`);
  }
}

export async function checkoutTicketsAtomic(params: {
  event: FsEvent;
  selections: Array<{ tier: FsTicketType; quantity: number }>;
  customerName: string;
  customerPhone: string;
}): Promise<{ orderId: string; tickets: FsTicket[]; totalKobo: number; paymentReference: string }> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('Please sign in with Google before completing checkout.');
  }

  const orderId = makeSafeId('ord');
  const paymentReference = `TW-PAY-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
  const validSelections = params.selections.filter((s) => Number.isInteger(s.quantity) && s.quantity >= 1);
  if (validSelections.length === 0) {
    throw new Error('Select at least one ticket to continue.');
  }

  try {
    const result = await runTransaction(firestoreDb, async (tx) => {
      const eventRef = doc(firestoreDb, 'events', params.event.id);
      const eventSnap = await tx.get(eventRef);
      if (!eventSnap.exists()) throw new Error('This event is no longer available.');
      const liveEvent = eventSnap.data() as FsEvent;
      if (liveEvent.status !== 'PUBLISHED') {
        throw new Error('Ticket sales are currently closed for this event.');
      }

      let subtotalKobo = 0;
      let totalTickets = 0;
      const verifiedLineItems: Array<{ liveTier: FsTicketType; quantity: number }> = [];

      for (const sel of validSelections) {
        const tierRef = doc(firestoreDb, 'events', params.event.id, 'ticketTypes', sel.tier.id);
        const tierSnap = await tx.get(tierRef);
        if (!tierSnap.exists()) throw new Error(`Ticket tier "${sel.tier.name}" was removed.`);
        const liveTier = tierSnap.data() as FsTicketType;

        if (!liveTier.isActive) {
          throw new Error(`Ticket tier "${liveTier.name}" is currently unavailable.`);
        }
        if (sel.quantity > liveTier.maxPerCustomer) {
          throw new Error(`Maximum ${liveTier.maxPerCustomer} tickets allowed for ${liveTier.name}.`);
        }
        if (liveTier.quantitySold + sel.quantity > liveTier.quantityAvailable) {
          throw new Error(`Not enough tickets remaining for ${liveTier.name}.`);
        }

        subtotalKobo += liveTier.priceKobo * sel.quantity;
        totalTickets += sel.quantity;
        verifiedLineItems.push({ liveTier, quantity: sel.quantity });
      }

      const platformFeeKobo = Math.round(subtotalKobo * 0.05);
      const processingFeeKobo = subtotalKobo > 0 ? 30000 : 0;
      const totalKobo = subtotalKobo + platformFeeKobo + processingFeeKobo;

      if (liveEvent.totalSold + totalTickets > liveEvent.maxCapacity) {
        throw new Error('This order exceeds remaining event capacity.');
      }

      // Increment event + tier inventory counts atomically
      tx.update(eventRef, {
        totalSold: liveEvent.totalSold + totalTickets,
        updatedAt: serverTimestamp(),
      });

      for (const item of verifiedLineItems) {
        const tierRef = doc(firestoreDb, 'events', params.event.id, 'ticketTypes', item.liveTier.id);
        tx.update(tierRef, {
          quantitySold: item.liveTier.quantitySold + item.quantity,
          updatedAt: serverTimestamp(),
        });
      }

      const orderDoc: FsOrder = {
        id: orderId,
        customerUid: user.uid,
        customerName: (params.customerName.trim() || user.displayName || 'Guest').slice(0, 120),
        customerEmail: user.email!,
        customerPhone: params.customerPhone.trim().slice(0, 40),
        eventId: liveEvent.id,
        eventTitle: liveEvent.title.slice(0, 160),
        organizerUid: liveEvent.organizerUid,
        currency: 'NGN',
        subtotalKobo,
        platformFeeKobo,
        processingFeeKobo,
        totalKobo,
        ticketCount: totalTickets,
        // Free orders finalize immediately; paid orders start PENDING (transitioned to PAID below for sandbox flow)
        status: totalKobo === 0 ? 'PAID' : 'PENDING',
        paymentReference,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      tx.set(doc(firestoreDb, 'orders', orderId), orderDoc);

      const issuedTickets: FsTicket[] = [];
      let ticketSeq = 0;
      for (const item of verifiedLineItems) {
        for (let i = 0; i < item.quantity; i++) {
          ticketSeq++;
          const ticketId = makeSafeId(`tkt${ticketSeq}`);
          const ticketNumber = `TKT-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 899999)}`;
          const qrCodeHash = generateHash(`${ticketNumber}_${liveEvent.id}_${orderId}_${user.uid}`);
          const ticketDoc: FsTicket = {
            id: ticketId,
            ticketNumber,
            orderId,
            eventId: liveEvent.id,
            organizerUid: liveEvent.organizerUid,
            eventTitle: liveEvent.title.slice(0, 160),
            eventDate: liveEvent.startDate,
            eventVenue: `${liveEvent.venue}, ${liveEvent.city}`.slice(0, 180),
            ticketTypeId: item.liveTier.id,
            ticketTypeName: item.liveTier.name.slice(0, 100),
            customerUid: user.uid,
            customerName: orderDoc.customerName,
            customerEmail: user.email!,
            qrCodeHash,
            status: 'VALID',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          tx.set(doc(firestoreDb, 'tickets', ticketId), ticketDoc);
          issuedTickets.push(ticketDoc);
        }
      }

      return { orderId, tickets: issuedTickets, totalKobo, paymentReference };
    });

    await logAuditAction({
      action: 'ORDER_CREATED',
      entityType: 'ORDER',
      entityId: result.orderId,
      summary: `Booked ${result.tickets.length} ticket(s) for "${params.event.title}" (${formatNaira(result.totalKobo)})`,
    });

    return result;
  } catch (err) {
    if (err instanceof Error && !err.message.includes('permission')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `orders/${orderId}`);
  }
}

export async function confirmSandboxOrderPayment(orderId: string): Promise<void> {
  try {
    await updateDoc(doc(firestoreDb, 'orders', orderId), {
      status: 'PAID',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orders/${orderId}`);
  }
}

export async function fetchMyTickets(uid: string): Promise<FsTicket[]> {
  try {
    const q = query(
      collection(firestoreDb, 'tickets'),
      where('customerUid', '==', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as FsTicket);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'tickets');
  }
}

export async function fetchEventAttendees(eventId: string, organizerUid: string, isAdmin: boolean): Promise<FsTicket[]> {
  try {
    const q = isAdmin
      ? query(collection(firestoreDb, 'tickets'), where('eventId', '==', eventId), limit(500))
      : query(
          collection(firestoreDb, 'tickets'),
          where('organizerUid', '==', organizerUid),
          where('eventId', '==', eventId),
          limit(500)
        );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as FsTicket);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'tickets');
  }
}

export async function fetchOrganizerOrders(organizerUid: string): Promise<FsOrder[]> {
  try {
    const q = query(
      collection(firestoreDb, 'orders'),
      where('organizerUid', '==', organizerUid),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as FsOrder);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'orders');
  }
}

export async function fetchAdminOrders(): Promise<FsOrder[]> {
  try {
    const q = query(collection(firestoreDb, 'orders'), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as FsOrder);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'orders');
  }
}

export async function fetchAdminAuditLogs(): Promise<FsAuditLog[]> {
  try {
    const q = query(collection(firestoreDb, 'audit_logs'), orderBy('createdAt', 'desc'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as FsAuditLog);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'audit_logs');
  }
}

export async function scanAndCheckInTicket(
  rawCode: string,
  organizerUid: string,
  isAdmin: boolean
): Promise<{ success: boolean; message: string; ticket?: FsTicket }> {
  let ticketNumber = rawCode.trim();
  try {
    const parsed = JSON.parse(ticketNumber);
    if (parsed?.tkt) ticketNumber = String(parsed.tkt);
  } catch {
    // Plain ticket number input
  }

  try {
    const q = isAdmin
      ? query(collection(firestoreDb, 'tickets'), where('ticketNumber', '==', ticketNumber), limit(1))
      : query(
          collection(firestoreDb, 'tickets'),
          where('organizerUid', '==', organizerUid),
          where('ticketNumber', '==', ticketNumber),
          limit(1)
        );
    const snap = await getDocs(q);
    if (snap.empty) {
      return { success: false, message: 'Ticket not found for your events.' };
    }

    const ticket = snap.docs[0].data() as FsTicket;
    if (ticket.status === 'USED') {
      return {
        success: false,
        message: `Already checked in at ${ticket.scannedAt ? new Date(ticket.scannedAt).toLocaleTimeString() : 'earlier'}.`,
        ticket,
      };
    }
    if (ticket.status !== 'VALID') {
      return { success: false, message: `Ticket is ${ticket.status} and cannot be admitted.`, ticket };
    }

    const scannedAt = new Date().toISOString();
    await updateDoc(doc(firestoreDb, 'tickets', ticket.id), {
      status: 'USED',
      scannedAt,
      scannedBy: auth.currentUser?.email || organizerUid,
      updatedAt: serverTimestamp(),
    });

    await logAuditAction({
      action: 'TICKET_SCANNED',
      entityType: 'TICKET',
      entityId: ticket.id,
      summary: `Checked in ${ticket.ticketNumber} (${ticket.customerName}) for ${ticket.eventTitle}`,
    });

    return {
      success: true,
      message: `Admitted ${ticket.customerName} — ${ticket.ticketTypeName}`,
      ticket: { ...ticket, status: 'USED', scannedAt },
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'tickets');
  }
}

export async function exportAttendeesToCsv(eventTitle: string, tickets: FsTicket[]): Promise<void> {
  const headers = ['Ticket Number', 'Attendee Name', 'Email', 'Tier', 'Status', 'Checked In At'];
  const rows = tickets.map((t) => [
    csvCell(t.ticketNumber),
    csvCell(t.customerName),
    csvCell(t.customerEmail),
    csvCell(t.ticketTypeName),
    csvCell(t.status),
    csvCell(t.scannedAt ? new Date(t.scannedAt).toLocaleString() : ''),
  ]);
  const csvContent = [headers.map(csvCell).join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${slugify(eventTitle)}-attendees.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function seedFeaturedCatalogOnce(): Promise<boolean> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in first to load the featured event catalog.');

  const seedRef = doc(firestoreDb, 'meta', 'seed_v1');
  const seedSnap = await getDoc(seedRef);
  if (seedSnap.exists()) return false;

  await ensureOrganizerProfile('TicketWave Curated');
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;

  const catalog: Array<{
    event: Omit<FsEvent, 'organizerUid' | 'createdAt' | 'updatedAt' | 'totalSold'>;
    tiers: Array<{ id: string; name: string; description: string; priceKobo: number; quantityAvailable: number; maxPerCustomer: number }>;
  }> = [
    {
      event: {
        id: 'evt_design_summit_2026',
        organizerName: 'Lagos Architecture Forum',
        title: 'West Africa Design & Architecture Summit',
        slug: 'west-africa-design-architecture-summit',
        description:
          'A full-day gathering of architects, industrial designers, and software builders exploring climate-responsive urbanism, craft traditions, and civic digital infrastructure across West Africa.',
        coverImage: EDITORIAL_COVER_OPTIONS[0].url,
        venue: 'Terra Kulture Auditorium',
        city: 'Lagos',
        country: 'Nigeria',
        category: 'Technology',
        startDate: new Date(now + 12 * day).toISOString(),
        endDate: new Date(now + 12 * day + 8 * 3600 * 1000).toISOString(),
        status: 'PUBLISHED',
        maxCapacity: 350,
        minPriceKobo: 1500000,
      },
      tiers: [
        { id: 'tt_das_std', name: 'Standard Pass', description: 'Main hall keynotes and exhibition floor access.', priceKobo: 1500000, quantityAvailable: 250, maxPerCustomer: 6 },
        { id: 'tt_das_pat', name: 'Patron & Workshop', description: 'Reserved front seating, breakout studio, and luncheon.', priceKobo: 4500000, quantityAvailable: 100, maxPerCustomer: 4 },
      ],
    },
    {
      event: {
        id: 'evt_courtyard_jazz_2026',
        organizerName: 'Ikoyi Listening Club',
        title: 'Sunset Brass & Afrobeat Courtyard Session',
        slug: 'sunset-brass-afrobeat-courtyard-session',
        description:
          'An open-air evening concert bringing together an eight-piece horn and percussion ensemble performing original arrangements under warm courtyard lanterns.',
        coverImage: EDITORIAL_COVER_OPTIONS[2].url,
        venue: 'The Courtyard Pavilion',
        city: 'Lagos',
        country: 'Nigeria',
        category: 'Music',
        startDate: new Date(now + 7 * day).toISOString(),
        endDate: new Date(now + 7 * day + 4 * 3600 * 1000).toISOString(),
        status: 'PUBLISHED',
        maxCapacity: 220,
        minPriceKobo: 1200000,
      },
      tiers: [
        { id: 'tt_cb_ga', name: 'General Standing', description: 'Courtyard entry with acoustic stage view.', priceKobo: 1200000, quantityAvailable: 160, maxPerCustomer: 6 },
        { id: 'tt_cb_tbl', name: 'Balcony Table Seat', description: 'Seated terrace view with welcome drink.', priceKobo: 2800000, quantityAvailable: 60, maxPerCustomer: 4 },
      ],
    },
    {
      event: {
        id: 'evt_monograph_gallery_2026',
        organizerName: 'Alabaster Contemporary',
        title: 'Woven Form & Bronze: Opening Preview',
        slug: 'woven-form-bronze-opening-preview',
        description:
          'Private viewing and curator walkthrough of contemporary West African textile tapestries and cast bronze sculpture works from fourteen emerging studios.',
        coverImage: EDITORIAL_COVER_OPTIONS[3].url,
        venue: 'Alabaster Gallery Hall',
        city: 'Abuja',
        country: 'Nigeria',
        category: 'Art & Design',
        startDate: new Date(now + 18 * day).toISOString(),
        endDate: new Date(now + 18 * day + 5 * 3600 * 1000).toISOString(),
        status: 'PUBLISHED',
        maxCapacity: 150,
        minPriceKobo: 0,
      },
      tiers: [
        { id: 'tt_mg_rsvp', name: 'Gallery RSVP', description: 'Complimentary admission to the opening walkthrough.', priceKobo: 0, quantityAvailable: 120, maxPerCustomer: 4 },
        { id: 'tt_mg_cat', name: 'Admission + Monograph', description: 'Entry plus signed 180-page exhibition catalog.', priceKobo: 2000000, quantityAvailable: 30, maxPerCustomer: 2 },
      ],
    },
    {
      event: {
        id: 'evt_supper_club_2026',
        organizerName: 'Table & Hearth Collective',
        title: 'Seasonal Courtyard Supper Club',
        slug: 'seasonal-courtyard-supper-club',
        description:
          'A communal five-course twilight dinner celebrating regional heirloom grains, coastal seafood, and botanical pairings served along a single oak table.',
        coverImage: EDITORIAL_COVER_OPTIONS[4].url,
        venue: 'Victoria Island Garden House',
        city: 'Lagos',
        country: 'Nigeria',
        category: 'Culinary',
        startDate: new Date(now + 22 * day).toISOString(),
        endDate: new Date(now + 22 * day + 4 * 3600 * 1000).toISOString(),
        status: 'PUBLISHED',
        maxCapacity: 48,
        minPriceKobo: 3800000,
      },
      tiers: [
        { id: 'tt_sc_seat', name: 'Communal Seat', description: 'Five-course seasonal menu with non-alcoholic pairing.', priceKobo: 3800000, quantityAvailable: 36, maxPerCustomer: 4 },
        { id: 'tt_sc_chef', name: 'Sommelier Pairing', description: 'Five-course dinner with curated wine pairing.', priceKobo: 5500000, quantityAvailable: 12, maxPerCustomer: 2 },
      ],
    },
  ];

  try {
    const batch = writeBatch(firestoreDb);
    for (const entry of catalog) {
      batch.set(doc(firestoreDb, 'events', entry.event.id), {
        ...entry.event,
        organizerUid: user.uid,
        totalSold: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      for (const tier of entry.tiers) {
        batch.set(doc(firestoreDb, 'events', entry.event.id, 'ticketTypes', tier.id), {
          ...tier,
          eventId: entry.event.id,
          organizerUid: user.uid,
          currency: 'NGN',
          quantitySold: 0,
          isActive: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
    batch.set(seedRef, {
      seededBy: user.uid,
      seededAt: serverTimestamp(),
    });
    await batch.commit();
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'meta/seed_v1');
  }
}
