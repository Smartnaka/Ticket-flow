export type EventCategory =
  | 'Technology'
  | 'Music'
  | 'Art & Design'
  | 'Culinary'
  | 'Business'
  | 'Culture'
  | 'Wellness'
  | 'General';

export type FsEventStatus = 'DRAFT' | 'PUBLISHED' | 'CANCELLED' | 'COMPLETED';
export type FsOrderStatus = 'PENDING' | 'PAID' | 'CANCELLED' | 'REFUNDED' | 'EXPIRED';
export type FsTicketStatus = 'VALID' | 'USED' | 'CANCELLED' | 'REFUNDED';
export type FsUserRole = 'CUSTOMER' | 'ORGANIZER' | 'ADMIN';

export const EVENT_CATEGORIES: EventCategory[] = [
  'Technology',
  'Music',
  'Art & Design',
  'Culinary',
  'Business',
  'Culture',
  'Wellness',
  'General',
];

export interface FsUserProfile {
  uid: string;
  email: string;
  displayName: string;
  phone?: string;
  role: FsUserRole;
  createdAt?: any;
  updatedAt?: any;
}

export interface FsOrganizerProfile {
  uid: string;
  organizationName: string;
  bio?: string;
  website?: string;
  isVerified: boolean;
  createdAt?: any;
  updatedAt?: any;
}

export interface FsTicketType {
  id: string;
  eventId: string;
  organizerUid: string;
  name: string;
  description: string;
  priceKobo: number;
  currency: 'NGN';
  quantityAvailable: number;
  quantitySold: number;
  maxPerCustomer: number;
  isActive: boolean;
  createdAt?: any;
  updatedAt?: any;
}

export interface FsEvent {
  id: string;
  organizerUid: string;
  organizerName: string;
  title: string;
  slug: string;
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
  minPriceKobo: number;
  totalSold: number;
  createdAt?: any;
  updatedAt?: any;
  ticketTypes?: FsTicketType[];
}

export interface FsOrder {
  id: string;
  customerUid: string;
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
  eventId: string;
  eventTitle: string;
  organizerUid: string;
  currency: 'NGN';
  subtotalKobo: number;
  platformFeeKobo: number;
  processingFeeKobo: number;
  totalKobo: number;
  ticketCount: number;
  status: FsOrderStatus;
  paymentReference: string;
  createdAt?: any;
  updatedAt?: any;
}

export interface FsTicket {
  id: string;
  ticketNumber: string;
  orderId: string;
  eventId: string;
  organizerUid: string;
  eventTitle: string;
  eventDate: string;
  eventVenue: string;
  ticketTypeId: string;
  ticketTypeName: string;
  customerUid: string;
  customerName: string;
  customerEmail: string;
  qrCodeHash: string;
  status: FsTicketStatus;
  scannedAt?: string;
  scannedBy?: string;
  createdAt?: any;
  updatedAt?: any;
}

export interface FsAuditLog {
  id: string;
  actorUid: string;
  actorEmail?: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  createdAt?: any;
}

export const EDITORIAL_COVER_OPTIONS = [
  { label: 'Auditorium Summit', url: '/src/assets/images/hero_event_stage_1798613390601.jpg' },
  { label: 'Architecture Talk', url: '/src/assets/images/event_tech_summit_1798613390779.jpg' },
  { label: 'Courtyard Concert', url: '/src/assets/images/event_music_concert_1798613391590.jpg' },
  { label: 'Gallery Opening', url: '/src/assets/images/event_art_exhibition_1798613392340.jpg' },
  { label: 'Supper Club', url: '/src/assets/images/event_culinary_evening_1798613391674.jpg' },
];
