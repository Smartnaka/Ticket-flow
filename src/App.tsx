import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Edit3,
  Plus,
  QrCode,
  Receipt,
  RefreshCw,
  Search,
  Ticket,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';

import { AdminConsole, AdminEventRow } from './components/AdminConsole';
import { AttendeeRosterModal } from './components/AttendeeRosterModal';
import { AuthModal } from './components/AuthModal';
import { CheckoutModal } from './components/CheckoutModal';
import { EventCard } from './components/EventCard';
import { Navbar } from './components/Navbar';
import { OrganizerCreateEventModal } from './components/OrganizerCreateEventModal';
import { OrganizerScanner } from './components/OrganizerScanner';
import { RefundModal } from './components/RefundModal';
import { TicketCard } from './components/TicketCard';
import { useAuth } from './context/AuthContext';
import { Event, EventStatus, Order, Ticket as TicketTypeItem, User, UserRole } from './types';

type OrganizerEventRow = Event & {
  ticket_types?: any[];
  sold_count: number;
  reserved_count: number;
  order_count: number;
  revenue_kobo: number;
};

type CustomerOrderRow = Order & {
  event_date?: string | null;
  event_venue?: string | null;
  event_city?: string | null;
  items?: Array<{
    id: string;
    ticket_type_name: string;
    quantity: number;
    unit_price_kobo: number;
    subtotal_kobo: number;
  }>;
  tickets?: TicketTypeItem[];
  payment_provider?: string | null;
  payment_status?: string | null;
};

const ORDER_STATUS_STYLES: Record<string, string> = {
  PAID: 'border-teal-200 bg-teal-50 text-teal-800',
  PENDING: 'border-amber-200 bg-amber-50 text-amber-800',
  REFUNDED: 'border-zinc-200 bg-zinc-100 text-zinc-700',
  CANCELLED: 'border-rose-200 bg-rose-50 text-rose-800',
  EXPIRED: 'border-rose-200 bg-rose-50 text-rose-800',
};

const EVENT_STATUS_STYLES: Record<EventStatus, string> = {
  PUBLISHED: 'border-teal-200 bg-teal-50 text-teal-800',
  DRAFT: 'border-zinc-200 bg-zinc-100 text-zinc-700',
  COMPLETED: 'border-sky-200 bg-sky-50 text-sky-800',
  CANCELLED: 'border-rose-200 bg-rose-50 text-rose-800',
};

export default function App() {
  const { firebaseUser, authReady, signOutUser, getIdToken } = useAuth();
  const [role, setRole] = useState<UserRole>('CUSTOMER');
  const [currentView, setCurrentView] = useState('events'); // events | event-detail | my-tickets | organizer-dashboard | admin-dashboard | payment-status
  const [user, setUser] = useState<User | null>(null);
  const [userToken, setUserToken] = useState<string | null>(null);

  const [globalNotice, setGlobalNotice] = useState<{ type: 'error' | 'info' | 'success'; message: string } | null>(null);

  const [events, setEvents] = useState<Event[]>([]);
  const [eventsError, setEventsError] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeEventDetail, setActiveEventDetail] = useState<any | null>(null);
  const [detailBannerFailed, setDetailBannerFailed] = useState(false);

  // Ticket selection quantities for detail view
  const [selectedQuantities, setSelectedQuantities] = useState<Record<string, number>>({});

  // Customer Tickets & Orders State
  const [myTicketsTab, setMyTicketsTab] = useState<'tickets' | 'orders'>('tickets');
  const [myTickets, setMyTickets] = useState<TicketTypeItem[]>([]);
  const [myOrders, setMyOrders] = useState<CustomerOrderRow[]>([]);
  const [myTicketsError, setMyTicketsError] = useState('');
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [cancellingOrderId, setCancellingOrderId] = useState<string | null>(null);

  // Organizer Dashboard State
  const [organizerAnalytics, setOrganizerAnalytics] = useState<any | null>(null);
  const [organizerEvents, setOrganizerEvents] = useState<OrganizerEventRow[]>([]);
  const [organizerError, setOrganizerError] = useState('');
  const [updatingEventId, setUpdatingEventId] = useState<string | null>(null);
  const [confirmDeleteEventId, setConfirmDeleteEventId] = useState<string | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [createEventModalOpen, setCreateEventModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<OrganizerEventRow | null>(null);
  const [rosterEvent, setRosterEvent] = useState<{ id: string; title: string } | null>(null);

  // Admin Hub State
  const [adminAnalytics, setAdminAnalytics] = useState<any | null>(null);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [adminEvents, setAdminEvents] = useState<AdminEventRow[]>([]);
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminError, setAdminError] = useState('');

  // Modals State
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [checkoutModalOpen, setCheckoutModalOpen] = useState(false);
  const [refundModalOpen, setRefundModalOpen] = useState(false);
  const [orderToRefund, setOrderToRefund] = useState<Order | null>(null);

  // Payment Status View Ref
  const [paymentStatusRef, setPaymentStatusRef] = useState<string | null>(null);
  const [paymentStatusData, setPaymentStatusData] = useState<any | null>(null);
  const [paymentStatusLoading, setPaymentStatusLoading] = useState(false);
  const [paymentStatusError, setPaymentStatusError] = useState('');

  const clearLocalSession = useCallback(() => {
    localStorage.removeItem('tw_auth_token');
    setUser(null);
    setUserToken(null);
    setRole('CUSTOMER');
    setMyTickets([]);
    setMyOrders([]);
    setOrganizerEvents([]);
    setOrganizerAnalytics(null);
    setAdminAnalytics(null);
    setAuditLogs([]);
    setAdminEvents([]);
    setCheckoutModalOpen(false);
  }, []);

  const handleAuthExpired = useCallback(
    (notice?: string) => {
      clearLocalSession();
      setCurrentView('events');
      if (notice) {
        setGlobalNotice({ type: 'info', message: notice });
      }
      setAuthModalOpen(true);
    },
    [clearLocalSession]
  );

  // Sync Firebase Google session with backend user record & live ID token
  useEffect(() => {
    if (!authReady) return;
    if (!firebaseUser) {
      clearLocalSession();
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const idToken = await getIdToken();
        if (!idToken || cancelled) return;

        const preferredRole = sessionStorage.getItem('tw_preferred_role') || undefined;
        const res = await fetch('/api/auth/firebase-sync', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify(preferredRole ? { preferred_role: preferredRole } : {}),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.user) {
          throw new Error(data?.error || 'Could not sync Google session');
        }
        if (cancelled) return;
        setUser(data.user as User);
        setUserToken(idToken);
        setRole(data.user.role);
        if (data.user.role === 'ADMIN') {
          setCheckoutModalOpen(false);
          setCurrentView((prev) =>
            prev === 'admin-dashboard' || prev === 'admin-events' ? prev : 'admin-dashboard'
          );
        }
      } catch (err: any) {
        if (!cancelled) {
          console.error('Firebase session sync failed:', err);
          setGlobalNotice({
            type: 'error',
            message: err?.message || 'Unable to verify your Google session. Please sign in again.',
          });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authReady, firebaseUser, getIdToken, clearLocalSession]);

  // Data Fetching (strictly guarded against 401/403/500 & non-array responses)
  const fetchEvents = useCallback(async () => {
    try {
      setEventsError('');
      const params = new URLSearchParams();
      if (selectedCategory) params.set('category', selectedCategory);
      if (searchQuery.trim()) params.set('search', searchQuery.trim());
      const res = await fetch(`/api/events?${params.toString()}`);
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || 'Could not load events right now.');
      }
      setEvents(Array.isArray(data) ? data : []);
    } catch (err: any) {
      setEvents([]);
      setEventsError(err?.message || 'Could not load events right now.');
    }
  }, [selectedCategory, searchQuery]);

  const fetchMyTickets = useCallback(async () => {
    if (!userToken) {
      setMyTickets([]);
      return;
    }
    try {
      setMyTicketsError('');
      const res = await fetch('/api/tickets/my-tickets', {
        headers: { Authorization: `Bearer ${userToken}` },
      });
      if (res.status === 401) {
        handleAuthExpired('Your session expired. Please sign in to view your tickets.');
        return;
      }
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || 'Could not load your tickets.');
      }
      setMyTickets(Array.isArray(data) ? data : []);
    } catch (err: any) {
      setMyTickets([]);
      setMyTicketsError(err?.message || 'Could not load your tickets.');
    }
  }, [userToken, handleAuthExpired]);

  const fetchMyOrders = useCallback(async () => {
    if (!userToken) {
      setMyOrders([]);
      return;
    }
    try {
      setMyTicketsError('');
      const res = await fetch('/api/checkout/my-orders', {
        headers: { Authorization: `Bearer ${userToken}` },
      });
      if (res.status === 401) {
        handleAuthExpired('Your session expired. Please sign in to view your orders.');
        return;
      }
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || 'Could not load your order history.');
      }
      setMyOrders(Array.isArray(data) ? data : []);
    } catch (err: any) {
      setMyOrders([]);
      setMyTicketsError(err?.message || 'Could not load your order history.');
    }
  }, [userToken, handleAuthExpired]);

  const fetchOrganizerData = useCallback(async () => {
    if (!userToken) {
      setOrganizerAnalytics(null);
      setOrganizerEvents([]);
      return;
    }
    try {
      setOrganizerError('');
      const [anRes, evtRes] = await Promise.all([
        fetch('/api/analytics/organizer', { headers: { Authorization: `Bearer ${userToken}` } }),
        fetch('/api/events/mine/list', { headers: { Authorization: `Bearer ${userToken}` } }),
      ]);

      if (anRes.status === 401 || evtRes.status === 401) {
        handleAuthExpired('Your session expired. Please sign in to access Organizer Studio.');
        return;
      }

      const [anData, evtData] = await Promise.all([
        anRes.json().catch(() => null),
        evtRes.json().catch(() => null),
      ]);

      if (!anRes.ok) {
        setOrganizerAnalytics(null);
        setOrganizerError(anData?.error || 'Could not load organizer analytics.');
      } else {
        setOrganizerAnalytics(anData);
      }

      if (!evtRes.ok) {
        setOrganizerEvents([]);
        setOrganizerError(evtData?.error || 'Could not load your events.');
      } else {
        setOrganizerEvents(Array.isArray(evtData) ? evtData : []);
      }
    } catch (err: any) {
      setOrganizerError(err?.message || 'Unable to load organizer data.');
    }
  }, [userToken, handleAuthExpired]);

  const fetchAdminAnalytics = useCallback(async () => {
    if (!userToken) {
      setAdminAnalytics(null);
      setAuditLogs([]);
      setAdminEvents([]);
      return;
    }
    try {
      setAdminLoading(true);
      setAdminError('');
      const [anRes, auditRes, eventsRes] = await Promise.all([
        fetch('/api/analytics/admin', { headers: { Authorization: `Bearer ${userToken}` } }),
        fetch('/api/analytics/audit-logs', { headers: { Authorization: `Bearer ${userToken}` } }),
        fetch('/api/events/mine/list', { headers: { Authorization: `Bearer ${userToken}` } }),
      ]);

      if (anRes.status === 401 || auditRes.status === 401 || eventsRes.status === 401) {
        handleAuthExpired('Your session expired. Please sign in to access Admin Console.');
        return;
      }

      const [anData, auditData, eventsData] = await Promise.all([
        anRes.json().catch(() => null),
        auditRes.json().catch(() => null),
        eventsRes.json().catch(() => null),
      ]);

      if (!anRes.ok) {
        setAdminAnalytics(null);
        setAdminError(anData?.error || 'Could not load platform metrics.');
      } else {
        setAdminAnalytics(anData);
      }

      if (!auditRes.ok) {
        setAuditLogs([]);
        setAdminError(auditData?.error || 'Could not load audit logs.');
      } else {
        setAuditLogs(Array.isArray(auditData) ? auditData : []);
      }

      if (!eventsRes.ok) {
        setAdminEvents([]);
        setAdminError(eventsData?.error || 'Could not load platform events.');
      } else {
        setAdminEvents(Array.isArray(eventsData) ? eventsData : []);
      }
    } catch (err: any) {
      setAdminError(err?.message || 'Unable to load admin console data.');
    } finally {
      setAdminLoading(false);
    }
  }, [userToken, handleAuthExpired]);

  // Hard role-based view guard: strictly isolate Admin Console from Attendee UI
  useEffect(() => {
    if (role === 'ADMIN') {
      if (currentView !== 'admin-dashboard' && currentView !== 'admin-events') {
        setCheckoutModalOpen(false);
        setCurrentView('admin-dashboard');
      }
    } else if (currentView === 'admin-dashboard' || currentView === 'admin-events') {
      setCurrentView('events');
    }
  }, [role, currentView]);

  useEffect(() => {
    if (role !== 'ADMIN') {
      fetchEvents();
    }
  }, [fetchEvents, role]);

  useEffect(() => {
    if (role === 'ADMIN') {
      if (currentView === 'admin-dashboard' || currentView === 'admin-events') {
        fetchAdminAnalytics();
      }
      return;
    }
    if (currentView === 'my-tickets') {
      fetchMyTickets();
      fetchMyOrders();
    }
    if (currentView === 'organizer-dashboard') {
      fetchOrganizerData();
    }
  }, [currentView, role, fetchMyTickets, fetchMyOrders, fetchOrganizerData, fetchAdminAnalytics]);

  // Handle URL Payment Callback Query once Firebase Auth state is resolved
  useEffect(() => {
    if (!authReady || role === 'ADMIN') return;
    const params = new URLSearchParams(window.location.search);
    const ref = params.get('ref');
    if (!ref) return;

    setPaymentStatusRef(ref);
    setCurrentView('payment-status');
    setPaymentStatusLoading(true);
    setPaymentStatusError('');

    (async () => {
      try {
        const freshToken = await getIdToken();
        const r = await fetch(`/api/payments/verify/${encodeURIComponent(ref)}`, {
          headers: freshToken ? { Authorization: `Bearer ${freshToken}` } : {},
        });
        const data = await r.json().catch(() => ({}));
        if (!r.ok) {
          throw new Error(data.error || `Unable to verify payment (HTTP ${r.status})`);
        }
        setPaymentStatusData(data);
      } catch (err: any) {
        setPaymentStatusError(err?.message || 'Unable to verify payment status right now.');
      } finally {
        setPaymentStatusLoading(false);
      }
    })();
  }, [authReady, firebaseUser, role, getIdToken]);

  const handleAuthSuccess = (userData: User, token: string) => {
    setUser(userData);
    setUserToken(token);
    setRole(userData.role);
    setGlobalNotice(null);

    if (userData.role === 'ORGANIZER') {
      setCurrentView('organizer-dashboard');
    } else if (userData.role === 'ADMIN') {
      setCurrentView('admin-dashboard');
    } else {
      setCurrentView('events');
    }
  };

  const handleLogout = async () => {
    try {
      await signOutUser();
    } catch (err) {
      console.error('Sign out error:', err);
    }
    clearLocalSession();
    setGlobalNotice(null);
    setCurrentView('events');
  };

  const handleRoleSwitch = async (nextRole: UserRole) => {
    if (nextRole !== 'CUSTOMER' && nextRole !== 'ORGANIZER') return;
    const freshToken = (await getIdToken()) || userToken;
    if (!freshToken) {
      setAuthModalOpen(true);
      return;
    }
    try {
      const res = await fetch('/api/auth/role', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${freshToken}`,
        },
        body: JSON.stringify({ role: nextRole }),
      });
      if (res.status === 401) {
        handleAuthExpired('Your session expired. Please sign in again.');
        return;
      }
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.user) {
        throw new Error(data?.error || 'Could not update account role.');
      }
      setUser(data.user);
      setUserToken(freshToken);
      setRole(data.user.role);
      setGlobalNotice({
        type: 'success',
        message:
          nextRole === 'ORGANIZER'
            ? 'Organizer Studio enabled. You can now publish and manage events.'
            : 'Switched back to attendee view.',
      });
      setCurrentView(nextRole === 'ORGANIZER' ? 'organizer-dashboard' : 'events');
    } catch (err: any) {
      setGlobalNotice({ type: 'error', message: err?.message || 'Could not update account role.' });
    }
  };

  // Open Event Details
  const handleEventClick = async (slug: string) => {
    setDetailBannerFailed(false);
    try {
      const res = await fetch(`/api/events/${encodeURIComponent(slug)}`, {
        headers: userToken ? { Authorization: `Bearer ${userToken}` } : {},
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) {
        setGlobalNotice({ type: 'error', message: data?.error || 'Could not load event details.' });
        return;
      }
      setActiveEventDetail(data);

      const initialQty: Record<string, number> = {};
      if (Array.isArray(data.ticket_types)) {
        data.ticket_types.forEach((tt: any) => {
          initialQty[tt.id] = 0;
        });
      }
      setSelectedQuantities(initialQty);
      setCurrentView('event-detail');
    } catch (err: any) {
      setGlobalNotice({ type: 'error', message: err?.message || 'Could not load event details.' });
    }
  };

  const handleQuantityChange = (ticketTypeId: string, delta: number, max: number) => {
    setSelectedQuantities((prev) => {
      const current = prev[ticketTypeId] || 0;
      const next = Math.max(0, Math.min(max, current + delta));
      return { ...prev, [ticketTypeId]: next };
    });
  };

  // Event Status Toggle (Organizer or Admin Oversight)
  const handleEventStatusChange = async (eventId: string, nextStatus: EventStatus) => {
    if (!userToken) return;
    setUpdatingEventId(eventId);
    setOrganizerError('');
    setAdminError('');
    try {
      const res = await fetch(`/api/events/${encodeURIComponent(eventId)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${userToken}`,
        },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (res.status === 401) {
        handleAuthExpired('Your session expired. Please sign in again.');
        return;
      }
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Could not update event status.');
      if (role === 'ADMIN') {
        await fetchAdminAnalytics();
      } else {
        await Promise.all([fetchOrganizerData(), fetchEvents()]);
      }
    } catch (err: any) {
      if (role === 'ADMIN') setAdminError(err?.message || 'Could not update event status.');
      else setOrganizerError(err?.message || 'Could not update event status.');
    } finally {
      setUpdatingEventId(null);
    }
  };

  // Event Delete (only permitted when 0 sold/reserved)
  const handleDeleteEvent = async (eventId: string) => {
    if (!userToken) return;
    setUpdatingEventId(eventId);
    setOrganizerError('');
    setAdminError('');
    try {
      const res = await fetch(`/api/events/${encodeURIComponent(eventId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${userToken}` },
      });
      if (res.status === 401) {
        handleAuthExpired('Your session expired. Please sign in again.');
        return;
      }
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Could not delete event.');
      setConfirmDeleteEventId(null);
      if (role === 'ADMIN') {
        await fetchAdminAnalytics();
      } else {
        await Promise.all([fetchOrganizerData(), fetchEvents()]);
      }
      setGlobalNotice({ type: 'success', message: 'Event deleted.' });
    } catch (err: any) {
      if (role === 'ADMIN') setAdminError(err?.message || 'Could not delete event.');
      else setOrganizerError(err?.message || 'Could not delete event.');
      setConfirmDeleteEventId(null);
    } finally {
      setUpdatingEventId(null);
    }
  };

  // Customer Cancel Pending Order Reservation
  const handleCancelOrder = async (orderId: string) => {
    if (!userToken) return;
    setCancellingOrderId(orderId);
    setMyTicketsError('');
    try {
      const res = await fetch(`/api/checkout/orders/${encodeURIComponent(orderId)}/cancel`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${userToken}` },
      });
      if (res.status === 401) {
        handleAuthExpired('Your session expired. Please sign in again.');
        return;
      }
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Could not cancel reservation.');
      await Promise.all([fetchMyOrders(), fetchMyTickets(), fetchEvents()]);
    } catch (err: any) {
      setMyTicketsError(err?.message || 'Could not cancel reservation.');
    } finally {
      setCancellingOrderId(null);
    }
  };

  // Prepare checkout items
  const selectedCheckoutItems = Array.isArray(activeEventDetail?.ticket_types)
    ? activeEventDetail.ticket_types
        .filter((tt: any) => (selectedQuantities[tt.id] || 0) > 0)
        .map((tt: any) => ({
          ticketType: tt,
          quantity: selectedQuantities[tt.id],
        }))
    : [];

  const totalSelectedTicketsCount = selectedCheckoutItems.reduce((s: number, i: any) => s + i.quantity, 0);
  const selectedSubtotalKobo = selectedCheckoutItems.reduce(
    (s: number, i: any) => s + i.ticketType.price_kobo * i.quantity,
    0
  );

  return (
    <div className="flex min-h-screen flex-col bg-zinc-50 font-sans text-zinc-950 selection:bg-teal-100 selection:text-teal-950">
      <Navbar
        currentRole={role}
        currentView={currentView}
        onNavigate={(view) => {
          setGlobalNotice(null);
          setCurrentView(view);
        }}
        onOpenAuthModal={() => {
          setAuthModalOpen(true);
        }}
        onRoleSwitch={handleRoleSwitch}
        user={user}
        onLogout={handleLogout}
      />

      {globalNotice && (
        <div className="mx-auto mt-4 w-full max-w-7xl px-4 sm:px-6 lg:px-8">
          <div
            className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-xs font-medium ${
              globalNotice.type === 'error'
                ? 'border-rose-200 bg-rose-50 text-rose-800'
                : globalNotice.type === 'success'
                ? 'border-teal-200 bg-teal-50 text-teal-900'
                : 'border-sky-200 bg-sky-50 text-sky-900'
            }`}
          >
            <span>{globalNotice.message}</span>
            <button
              onClick={() => setGlobalNotice(null)}
              aria-label="Dismiss notice"
              className="rounded p-0.5 hover:bg-black/5"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <main className={`flex-1 ${role === 'ADMIN' ? 'bg-slate-50' : ''}`}>
        {/* ADMIN WORKSPACE (strictly isolated from Attendee/Booking UI) */}
        {role === 'ADMIN' && (
          <AdminConsole
            activeTab={currentView === 'admin-events' ? 'admin-events' : 'admin-dashboard'}
            onTabChange={(tab) => setCurrentView(tab)}
            analytics={adminAnalytics}
            auditLogs={auditLogs}
            events={adminEvents}
            error={adminError}
            loading={adminLoading}
            updatingEventId={updatingEventId}
            onRefresh={fetchAdminAnalytics}
            onStatusChange={handleEventStatusChange}
            onDeleteEvent={handleDeleteEvent}
            onInspectAttendees={(evt) => setRosterEvent(evt)}
          />
        )}

        {/* VIEW 1: PUBLIC EVENTS DISCOVERY (Attendees & Guests only) */}
        {role !== 'ADMIN' && currentView === 'events' && (
          <div className="mx-auto max-w-7xl space-y-8 px-4 py-8 sm:px-6 lg:px-8">
            <div className="rounded-xl border border-zinc-200 bg-white p-7 sm:p-10">
              <div className="relative z-10 max-w-2xl space-y-4">
                <span className="inline-flex items-center space-x-2 rounded-md border border-teal-200 bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-800">
                  <Ticket className="h-3.5 w-3.5" />
                  <span>Verified Ticketing &amp; Fast Checkout</span>
                </span>
                <h1 className="text-3xl font-semibold leading-tight tracking-tight text-zinc-950 sm:text-4xl">
                  Find events worth leaving home for
                </h1>
                <p className="text-sm leading-relaxed text-zinc-700 sm:text-base">
                  Browse upcoming events, buy official tickets, and keep every pass and receipt in one place.
                </p>
              </div>
            </div>

            {/* Filter & Search Bar */}
            <div className="flex flex-col items-center justify-between gap-4 rounded-lg border border-zinc-200 bg-white p-3 sm:flex-row">
              <div className="relative w-full sm:w-80">
                <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-zinc-500" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search events, cities, venues..."
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 py-2 pl-10 pr-4 text-xs text-zinc-950 placeholder:text-zinc-500 focus:border-teal-600 focus:bg-white focus:outline-none"
                />
              </div>

              <div className="flex w-full items-center space-x-1.5 overflow-x-auto pb-1 sm:w-auto sm:pb-0">
                {['All', 'Technology & AI', 'Music & Concerts', 'Business & Finance', 'Arts & Culture', 'Sports'].map(
                  (cat) => (
                    <button
                      key={cat}
                      onClick={() => setSelectedCategory(cat)}
                      className={`whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                        selectedCategory === cat
                          ? 'bg-teal-700 text-white'
                          : 'border border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950'
                      }`}
                    >
                      {cat}
                    </button>
                  )
                )}
              </div>
            </div>

            {eventsError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-xs font-medium text-rose-800">
                {eventsError}
              </div>
            )}

            {/* Events Grid */}
            {events.length === 0 ? (
              <div className="space-y-3 rounded-xl border border-zinc-200 bg-white py-16 text-center">
                <Calendar className="mx-auto h-10 w-10 text-zinc-400" />
                <p className="text-sm font-semibold text-zinc-700">No events matching your search criteria.</p>
                {(searchQuery || selectedCategory !== 'All') && (
                  <button
                    onClick={() => {
                      setSearchQuery('');
                      setSelectedCategory('All');
                    }}
                    className="rounded-lg border border-zinc-200 bg-zinc-50 px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-100"
                  >
                    Clear filters
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
                {events.map((evt) => (
                  <EventCard key={evt.id} event={evt} onClick={handleEventClick} />
                ))}
              </div>
            )}
          </div>
        )}

        {/* VIEW 2: PUBLIC EVENT DETAIL (Attendees & Guests only) */}
        {role !== 'ADMIN' && currentView === 'event-detail' && activeEventDetail && (
          <div className="mx-auto max-w-5xl space-y-8 px-4 py-8 sm:px-6 lg:px-8">
            <button
              onClick={() => setCurrentView('events')}
              className="flex items-center space-x-1 text-xs font-semibold text-teal-700 transition hover:text-teal-800"
            >
              <span>← Back to Events</span>
            </button>

            <div className="relative h-72 w-full overflow-hidden rounded-xl border border-zinc-200 bg-zinc-100 shadow-sm sm:h-96">
              {detailBannerFailed || !activeEventDetail.cover_image ? (
                <div className="h-full w-full bg-gradient-to-br from-teal-700 to-teal-900" />
              ) : (
                <img
                  src={activeEventDetail.cover_image}
                  alt={activeEventDetail.title}
                  onError={() => setDetailBannerFailed(true)}
                  className="h-full w-full object-cover"
                />
              )}
              <div className="absolute bottom-5 left-5 right-5 max-w-2xl space-y-2 rounded-lg border border-zinc-200 bg-white/95 p-4 shadow-sm">
                <span className="inline-block rounded-md border border-teal-200 bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-800">
                  {activeEventDetail.category}
                </span>
                <h1 className="text-2xl font-extrabold text-zinc-950 sm:text-4xl">{activeEventDetail.title}</h1>
                <p className="text-xs text-zinc-700 sm:text-sm">
                  Hosted by <span className="font-semibold text-zinc-950">{activeEventDetail.organizer_name}</span>
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
              <div className="space-y-6 lg:col-span-2">
                <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-6">
                  <h3 className="text-lg font-bold text-zinc-950">About This Event</h3>
                  <p className="whitespace-pre-line text-sm leading-relaxed text-zinc-700">
                    {activeEventDetail.description}
                  </p>
                </div>

                <div className="space-y-3 rounded-xl border border-zinc-200 bg-white p-6">
                  <h3 className="text-lg font-bold text-zinc-950">Date &amp; Venue</h3>
                  <div className="grid grid-cols-1 gap-4 text-xs text-zinc-700 sm:grid-cols-2">
                    <div className="space-y-1 rounded-lg border border-zinc-200 bg-zinc-50 p-3.5">
                      <span className="font-semibold uppercase text-zinc-600">Start Date</span>
                      <p className="text-sm font-bold text-zinc-950">
                        {new Date(activeEventDetail.start_date).toLocaleString()}
                      </p>
                    </div>
                    <div className="space-y-1 rounded-lg border border-zinc-200 bg-zinc-50 p-3.5">
                      <span className="font-semibold uppercase text-zinc-600">Venue</span>
                      <p className="text-sm font-bold text-zinc-950">
                        {activeEventDetail.venue}, {activeEventDetail.city}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-6">
                <div className="sticky top-24 space-y-6 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
                  <h3 className="flex items-center justify-between text-lg font-bold text-zinc-950">
                    <span>Select Tickets</span>
                    <Ticket className="h-5 w-5 text-teal-700" />
                  </h3>

                  <div className="space-y-4">
                    {(activeEventDetail.ticket_types || []).map((tt: any) => {
                      const qty = selectedQuantities[tt.id] || 0;
                      const remaining = Math.max(0, tt.quantity_available - tt.quantity_sold - tt.quantity_reserved);
                      const maxAllowed = Math.min(remaining, tt.max_per_customer);

                      return (
                        <div key={tt.id} className="space-y-3 rounded-lg border border-zinc-200 bg-zinc-50 p-4">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <h4 className="text-sm font-bold text-zinc-950">{tt.name}</h4>
                              {tt.description && (
                                <p className="text-[11px] leading-snug text-zinc-600">{tt.description}</p>
                              )}
                            </div>
                            <span className="flex-shrink-0 font-mono text-sm font-bold tabular-nums text-teal-800">
                              {tt.price_kobo === 0 ? 'Free' : `₦${(tt.price_kobo / 100).toLocaleString()}`}
                            </span>
                          </div>

                          <div className="flex items-center justify-between border-t border-zinc-200/70 pt-2 text-xs">
                            <span className={remaining === 0 ? 'font-semibold text-rose-700' : 'text-zinc-600'}>
                              {remaining === 0 ? 'Sold out' : `${remaining} remaining`}
                            </span>

                            <div className="flex items-center space-x-2 rounded-lg border border-zinc-200 bg-white p-1">
                              <button
                                onClick={() => handleQuantityChange(tt.id, -1, maxAllowed)}
                                disabled={qty === 0}
                                aria-label={`Decrease quantity for ${tt.name}`}
                                className="h-6 w-6 rounded bg-zinc-100 font-bold text-zinc-700 hover:bg-zinc-200 disabled:opacity-35"
                              >
                                -
                              </button>
                              <span className="w-5 text-center font-mono text-sm font-bold tabular-nums text-zinc-950">
                                {qty}
                              </span>
                              <button
                                onClick={() => handleQuantityChange(tt.id, 1, maxAllowed)}
                                disabled={qty >= maxAllowed}
                                aria-label={`Increase quantity for ${tt.name}`}
                                className="h-6 w-6 rounded bg-teal-700 font-bold text-white hover:bg-teal-800 disabled:opacity-35"
                              >
                                +
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {totalSelectedTicketsCount > 0 && (
                    <div className="flex items-center justify-between border-t border-zinc-100 pt-3 text-sm">
                      <span className="font-medium text-zinc-700">
                        Subtotal ({totalSelectedTicketsCount} {totalSelectedTicketsCount === 1 ? 'pass' : 'passes'})
                      </span>
                      <span className="font-mono font-bold tabular-nums text-zinc-950">
                        {selectedSubtotalKobo === 0 ? 'Free' : `₦${(selectedSubtotalKobo / 100).toLocaleString()}`}
                      </span>
                    </div>
                  )}

                  <button
                    onClick={() => setCheckoutModalOpen(true)}
                    disabled={totalSelectedTicketsCount === 0}
                    className="w-full rounded-lg bg-teal-700 py-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-teal-800 disabled:opacity-45"
                  >
                    {totalSelectedTicketsCount === 0
                      ? 'Select at least 1 ticket'
                      : `Proceed to Checkout (${totalSelectedTicketsCount} ${totalSelectedTicketsCount === 1 ? 'Pass' : 'Passes'})`}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* VIEW 3: CUSTOMER TICKETS & ORDERS PORTAL */}
        {role !== 'ADMIN' && currentView === 'my-tickets' && (
          <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-200 pb-4">
              <div>
                <h1 className="text-2xl font-extrabold text-zinc-950">My Tickets &amp; Orders</h1>
                <p className="text-xs text-zinc-600">Entrance QR passes, order history, and itemized receipts</p>
              </div>

              <div className="flex items-center gap-2">
                <div className="inline-flex rounded-lg border border-zinc-200 bg-white p-1">
                  <button
                    onClick={() => setMyTicketsTab('tickets')}
                    className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition ${
                      myTicketsTab === 'tickets' ? 'bg-teal-700 text-white' : 'text-zinc-700 hover:bg-zinc-100'
                    }`}
                  >
                    Tickets ({myTickets.length})
                  </button>
                  <button
                    onClick={() => setMyTicketsTab('orders')}
                    className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition ${
                      myTicketsTab === 'orders' ? 'bg-teal-700 text-white' : 'text-zinc-700 hover:bg-zinc-100'
                    }`}
                  >
                    Orders &amp; Receipts ({myOrders.length})
                  </button>
                </div>

                <button
                  onClick={() => {
                    fetchMyTickets();
                    fetchMyOrders();
                  }}
                  aria-label="Refresh tickets and orders"
                  className="rounded-lg border border-zinc-200 bg-white p-2 text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-950"
                >
                  <RefreshCw className="h-4 w-4" />
                </button>
              </div>
            </div>

            {myTicketsError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-xs font-medium text-rose-800">
                {myTicketsError}
              </div>
            )}

            {myTicketsTab === 'tickets' ? (
              myTickets.length === 0 ? (
                <div className="space-y-3 rounded-xl border border-zinc-200 bg-white py-16 text-center">
                  <Ticket className="mx-auto h-10 w-10 text-zinc-400" />
                  <p className="text-sm font-semibold text-zinc-700">No active tickets found.</p>
                  <button
                    onClick={() => setCurrentView('events')}
                    className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                  >
                    Browse Events
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
                  {myTickets.map((t) => (
                    <TicketCard key={t.id} ticket={t} />
                  ))}
                </div>
              )
            ) : myOrders.length === 0 ? (
              <div className="space-y-3 rounded-xl border border-zinc-200 bg-white py-16 text-center">
                <Receipt className="mx-auto h-10 w-10 text-zinc-400" />
                <p className="text-sm font-semibold text-zinc-700">No orders yet.</p>
                <button
                  onClick={() => setCurrentView('events')}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  Browse Events
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {myOrders.map((ord) => {
                  const isExpanded = expandedOrderId === ord.id;
                  const statusClass = ORDER_STATUS_STYLES[ord.status] || 'border-zinc-200 bg-zinc-100 text-zinc-700';

                  return (
                    <div key={ord.id} className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
                      <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="truncate text-base font-bold text-zinc-950">{ord.event_title}</h3>
                            <span className={`rounded-md border px-2 py-0.5 text-[11px] font-bold ${statusClass}`}>
                              {ord.status}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-600">
                            <span className="font-mono text-[11px]">#{ord.id}</span>
                            <span className="tabular-nums">{new Date(ord.created_at).toLocaleString()}</span>
                            {ord.event_venue && <span>{ord.event_venue}</span>}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-3 sm:flex-shrink-0">
                          <span className="font-mono text-base font-bold tabular-nums text-zinc-950">
                            {ord.total_kobo === 0 ? 'Free' : `₦${(ord.total_kobo / 100).toLocaleString()}`}
                          </span>

                          {ord.status === 'PENDING' && (
                            <button
                              onClick={() => handleCancelOrder(ord.id)}
                              disabled={cancellingOrderId === ord.id}
                              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-50"
                            >
                              {cancellingOrderId === ord.id ? 'Cancelling...' : 'Cancel Hold'}
                            </button>
                          )}

                          <button
                            onClick={() => setExpandedOrderId(isExpanded ? null : ord.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-100"
                          >
                            <Receipt className="h-3.5 w-3.5" />
                            <span>Receipt</span>
                            {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                          </button>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="space-y-4 border-t border-zinc-100 bg-zinc-50/70 p-5 text-xs">
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                            <div>
                              <span className="block text-[11px] font-semibold uppercase text-zinc-500">Reference</span>
                              <span className="font-mono text-zinc-900">{ord.payment_reference}</span>
                            </div>
                            <div>
                              <span className="block text-[11px] font-semibold uppercase text-zinc-500">Attendee</span>
                              <span className="text-zinc-900">
                                {ord.customer_name} ({ord.customer_email})
                              </span>
                            </div>
                            <div>
                              <span className="block text-[11px] font-semibold uppercase text-zinc-500">Payment</span>
                              <span className="text-zinc-900">
                                {ord.total_kobo === 0
                                  ? 'Free Registration'
                                  : ord.payment_provider
                                  ? `${ord.payment_provider} (${ord.payment_status || ord.status})`
                                  : ord.status}
                              </span>
                            </div>
                          </div>

                          {Array.isArray(ord.items) && ord.items.length > 0 && (
                            <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white">
                              <table className="w-full text-left text-xs">
                                <thead className="border-b border-zinc-100 bg-zinc-50 text-[11px] font-semibold uppercase text-zinc-600">
                                  <tr>
                                    <th className="px-3.5 py-2">Ticket Tier</th>
                                    <th className="px-3.5 py-2 text-center">Qty</th>
                                    <th className="px-3.5 py-2 text-right">Unit Price</th>
                                    <th className="px-3.5 py-2 text-right">Line Total</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-zinc-100">
                                  {ord.items.map((item) => (
                                    <tr key={item.id}>
                                      <td className="px-3.5 py-2 font-medium text-zinc-900">{item.ticket_type_name}</td>
                                      <td className="px-3.5 py-2 text-center font-mono tabular-nums text-zinc-700">
                                        {item.quantity}
                                      </td>
                                      <td className="px-3.5 py-2 text-right font-mono tabular-nums text-zinc-700">
                                        {item.unit_price_kobo === 0
                                          ? 'Free'
                                          : `₦${(item.unit_price_kobo / 100).toLocaleString()}`}
                                      </td>
                                      <td className="px-3.5 py-2 text-right font-mono font-semibold tabular-nums text-zinc-950">
                                        {item.subtotal_kobo === 0
                                          ? 'Free'
                                          : `₦${(item.subtotal_kobo / 100).toLocaleString()}`}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}

                          <div className="ml-auto max-w-xs space-y-1.5 text-xs">
                            <div className="flex justify-between text-zinc-600">
                              <span>Subtotal</span>
                              <span className="font-mono tabular-nums">₦{(ord.subtotal_kobo / 100).toLocaleString()}</span>
                            </div>
                            <div className="flex justify-between text-zinc-600">
                              <span>Platform fee</span>
                              <span className="font-mono tabular-nums">
                                ₦{(ord.platform_fee_kobo / 100).toLocaleString()}
                              </span>
                            </div>
                            <div className="flex justify-between text-zinc-600">
                              <span>Processing fee</span>
                              <span className="font-mono tabular-nums">
                                ₦{(ord.processing_fee_kobo / 100).toLocaleString()}
                              </span>
                            </div>
                            <div className="flex justify-between border-t border-zinc-200 pt-1.5 text-sm font-bold text-zinc-950">
                              <span>Total</span>
                              <span className="font-mono tabular-nums">
                                {ord.total_kobo === 0 ? 'Free' : `₦${(ord.total_kobo / 100).toLocaleString()}`}
                              </span>
                            </div>
                          </div>

                          {ord.status === 'PAID' && ord.tickets && ord.tickets.length > 0 && (
                            <div className="flex justify-end">
                              <button
                                onClick={() => setMyTicketsTab('tickets')}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                              >
                                <QrCode className="h-3.5 w-3.5" />
                                <span>View {ord.tickets.length} QR {ord.tickets.length === 1 ? 'Pass' : 'Passes'}</span>
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* VIEW 4: ORGANIZER STUDIO */}
        {role !== 'ADMIN' && currentView === 'organizer-dashboard' && (
          <div className="mx-auto max-w-7xl space-y-8 px-4 py-8 sm:px-6 lg:px-8">
            <div className="flex flex-col justify-between gap-4 border-b border-zinc-200 pb-5 sm:flex-row sm:items-center">
              <div>
                <h1 className="text-2xl font-extrabold text-zinc-950">Organizer Studio</h1>
                <p className="text-xs text-zinc-600">Manage events, export attendee rosters, track sales, and check in guests</p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  onClick={() => setScannerOpen(!scannerOpen)}
                  className={`flex items-center space-x-2 rounded-lg border px-4 py-2.5 text-xs font-semibold transition ${
                    scannerOpen
                      ? 'border-teal-700 bg-teal-700 text-white'
                      : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100'
                  }`}
                >
                  <QrCode className="h-4 w-4" />
                  <span>{scannerOpen ? 'Close Scanner' : 'Check-In Scanner'}</span>
                </button>

                <button
                  onClick={() => {
                    setEditingEvent(null);
                    setCreateEventModalOpen(true);
                  }}
                  className="flex items-center space-x-2 rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-teal-800"
                >
                  <Plus className="h-4 w-4" />
                  <span>Create Event</span>
                </button>
              </div>
            </div>

            {organizerError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-xs font-medium text-rose-800">
                {organizerError}
              </div>
            )}

            {/* Live Camera & Manual Scanner */}
            {scannerOpen && (
              <OrganizerScanner
                token={userToken}
                onAuthExpired={() => handleAuthExpired('Your session expired. Please sign in again.')}
              />
            )}

            {/* Analytics Metric Cards */}
            {organizerAnalytics && (
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
                <div className="space-y-1 rounded-lg border border-zinc-200 bg-white p-4">
                  <span className="text-[11px] font-bold uppercase text-zinc-600">Total Revenue</span>
                  <p className="font-mono text-lg font-bold tabular-nums text-teal-800">
                    ₦{((organizerAnalytics.total_revenue_kobo || 0) / 100).toLocaleString()}
                  </p>
                </div>

                <div className="space-y-1 rounded-lg border border-zinc-200 bg-white p-4">
                  <span className="text-[11px] font-bold uppercase text-zinc-600">Tickets Sold</span>
                  <p className="font-mono text-lg font-bold tabular-nums text-zinc-950">
                    {organizerAnalytics.tickets_sold || 0}
                  </p>
                </div>

                <div className="space-y-1 rounded-lg border border-zinc-200 bg-white p-4">
                  <span className="text-[11px] font-bold uppercase text-zinc-600">Stock Remaining</span>
                  <p className="font-mono text-lg font-bold tabular-nums text-amber-800">
                    {organizerAnalytics.tickets_remaining || 0}
                  </p>
                </div>

                <div className="space-y-1 rounded-lg border border-zinc-200 bg-white p-4">
                  <span className="text-[11px] font-bold uppercase text-zinc-600">Checked In</span>
                  <p className="font-mono text-lg font-bold tabular-nums text-teal-800">
                    {organizerAnalytics.total_attendees_scanned || 0}
                  </p>
                </div>

                <div className="space-y-1 rounded-lg border border-zinc-200 bg-white p-4">
                  <span className="text-[11px] font-bold uppercase text-zinc-600">Conversion Rate</span>
                  <p className="font-mono text-lg font-bold tabular-nums text-teal-800">
                    {organizerAnalytics.conversion_rate || 0}%
                  </p>
                </div>

                <div className="space-y-1 rounded-lg border border-zinc-200 bg-white p-4">
                  <span className="text-[11px] font-bold uppercase text-zinc-600">Total Orders</span>
                  <p className="font-mono text-lg font-bold tabular-nums text-zinc-900">
                    {organizerAnalytics.total_orders || 0}
                  </p>
                </div>
              </div>
            )}

            {/* Your Events Management Table */}
            <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-zinc-950">Your Events ({organizerEvents.length})</h2>
                <button
                  onClick={fetchOrganizerData}
                  aria-label="Refresh organizer events"
                  className="rounded-lg border border-zinc-200 p-1.5 text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950"
                >
                  <RefreshCw className="h-4 w-4" />
                </button>
              </div>

              {organizerEvents.length === 0 ? (
                <div className="space-y-3 rounded-lg border border-dashed border-zinc-300 bg-zinc-50 py-12 text-center">
                  <Calendar className="mx-auto h-9 w-9 text-zinc-400" />
                  <p className="text-sm font-semibold text-zinc-700">You haven&apos;t created any events yet.</p>
                  <button
                    onClick={() => {
                      setEditingEvent(null);
                      setCreateEventModalOpen(true);
                    }}
                    className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                  >
                    Create Your First Event
                  </button>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] text-left text-xs text-zinc-700">
                    <thead className="border-b border-zinc-200 bg-zinc-50 text-[11px] font-semibold uppercase text-zinc-600">
                      <tr>
                        <th className="p-3">Event</th>
                        <th className="p-3">Sales Progress</th>
                        <th className="p-3">Status</th>
                        <th className="p-3 text-right">Revenue</th>
                        <th className="p-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100">
                      {organizerEvents.map((evt) => {
                        const totalCap =
                          evt.ticket_types?.reduce((sum, tt) => sum + tt.quantity_available, 0) ||
                          evt.max_capacity ||
                          0;
                        const pct = totalCap > 0 ? Math.min(100, Math.round((evt.sold_count / totalCap) * 100)) : 0;
                        const canDelete = evt.sold_count === 0 && evt.reserved_count === 0 && evt.order_count === 0;
                        const statusStyle = EVENT_STATUS_STYLES[evt.status] || 'border-zinc-200 bg-zinc-100 text-zinc-700';

                        return (
                          <tr key={evt.id} className="hover:bg-zinc-50/70">
                            <td className="p-3">
                              <p className="font-bold text-zinc-950">{evt.title}</p>
                              <p className="text-[11px] text-zinc-600">
                                {new Date(evt.start_date).toLocaleDateString()} · {evt.venue}, {evt.city}
                              </p>
                            </td>
                            <td className="p-3">
                              <div className="w-40 space-y-1">
                                <div className="flex justify-between font-mono text-[11px] tabular-nums">
                                  <span className="font-semibold text-zinc-900">
                                    {evt.sold_count} / {totalCap}
                                  </span>
                                  <span className="text-zinc-500">{pct}%</span>
                                </div>
                                <div className="h-1.5 overflow-hidden rounded-full bg-zinc-200">
                                  <div
                                    className="h-full rounded-full bg-teal-600 transition-all"
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                                {evt.reserved_count > 0 && (
                                  <span className="block text-[10px] font-medium text-amber-800">
                                    {evt.reserved_count} held in checkout
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="p-3">
                              <select
                                aria-label={`Status for ${evt.title}`}
                                value={evt.status}
                                disabled={updatingEventId === evt.id}
                                onChange={(e) => handleEventStatusChange(evt.id, e.target.value as EventStatus)}
                                className={`rounded-md border px-2.5 py-1 text-[11px] font-bold focus:outline-none ${statusStyle}`}
                              >
                                <option value="PUBLISHED">Published</option>
                                <option value="DRAFT">Draft</option>
                                <option value="COMPLETED">Completed</option>
                                <option value="CANCELLED">Cancelled</option>
                              </select>
                            </td>
                            <td className="p-3 text-right font-mono font-bold tabular-nums text-teal-800">
                              ₦{(evt.revenue_kobo / 100).toLocaleString()}
                            </td>
                            <td className="p-3">
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  onClick={() => setRosterEvent({ id: evt.id, title: evt.title })}
                                  className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-100"
                                >
                                  <Users className="h-3.5 w-3.5" />
                                  <span>Attendees</span>
                                </button>
                                <button
                                  onClick={() => {
                                    setEditingEvent(evt);
                                    setCreateEventModalOpen(true);
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-100"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                  <span>Edit</span>
                                </button>
                                {confirmDeleteEventId === evt.id ? (
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      onClick={() => handleDeleteEvent(evt.id)}
                                      disabled={updatingEventId === evt.id}
                                      className="rounded-md bg-rose-700 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
                                    >
                                      Confirm
                                    </button>
                                    <button
                                      onClick={() => setConfirmDeleteEventId(null)}
                                      className="rounded-md border border-zinc-200 px-2 py-1.5 text-[11px] font-semibold text-zinc-600 hover:bg-zinc-100"
                                    >
                                      No
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    onClick={() => setConfirmDeleteEventId(evt.id)}
                                    disabled={!canDelete || updatingEventId === evt.id}
                                    title={
                                      canDelete
                                        ? 'Delete event'
                                        : 'Events with sold tickets or orders cannot be deleted — change status instead.'
                                    }
                                    className="rounded-md border border-zinc-200 bg-white p-1.5 text-zinc-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-35"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Recent Orders & Refunds Table */}
            {Array.isArray(organizerAnalytics?.recent_transactions) &&
              organizerAnalytics.recent_transactions.length > 0 && (
                <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
                  <h3 className="text-base font-bold text-zinc-950">Recent Customer Transactions</h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs text-zinc-700">
                      <thead className="border-b border-zinc-200 bg-zinc-50 text-[11px] font-semibold uppercase text-zinc-600">
                        <tr>
                          <th className="p-3">Order ID</th>
                          <th className="p-3">Customer</th>
                          <th className="p-3">Event</th>
                          <th className="p-3">Amount</th>
                          <th className="p-3">Status</th>
                          <th className="p-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100 font-mono">
                        {organizerAnalytics.recent_transactions.map((ord: Order) => (
                          <tr key={ord.id} className="hover:bg-zinc-50/70">
                            <td className="p-3 font-semibold text-teal-800">{ord.id}</td>
                            <td className="p-3 font-sans text-zinc-900">{ord.customer_name}</td>
                            <td className="max-w-xs truncate p-3 font-sans text-zinc-700">{ord.event_title}</td>
                            <td className="p-3 font-bold tabular-nums text-teal-800">
                              ₦{(ord.total_kobo / 100).toLocaleString()}
                            </td>
                            <td className="p-3">
                              <span
                                className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                                  ORDER_STATUS_STYLES[ord.status] || 'border-zinc-200 bg-zinc-100 text-zinc-700'
                                }`}
                              >
                                {ord.status}
                              </span>
                            </td>
                            <td className="p-3 text-right">
                              {ord.status === 'PAID' && (
                                <button
                                  onClick={() => {
                                    setOrderToRefund(ord);
                                    setRefundModalOpen(true);
                                  }}
                                  className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 font-sans text-[11px] font-semibold text-amber-800 transition hover:bg-amber-100"
                                >
                                  Refund Order
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
          </div>
        )}

        {/* VIEW 6: PAYMENT STATUS CALLBACK PAGE */}
        {role !== 'ADMIN' && currentView === 'payment-status' && (
          <div className="mx-auto my-16 max-w-md px-4">
            <div className="space-y-6 rounded-xl border border-zinc-200 bg-white p-8 text-center shadow-sm">
              {paymentStatusLoading ? (
                <div className="space-y-3 py-4">
                  <RefreshCw className="mx-auto h-8 w-8 animate-spin text-teal-700" />
                  <h2 className="text-xl font-bold text-zinc-950">Verifying Payment...</h2>
                  <p className="text-xs text-zinc-600">
                    Checking order reference <span className="font-mono">{paymentStatusRef}</span>
                  </p>
                </div>
              ) : paymentStatusError ? (
                <div className="space-y-4">
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-rose-200 bg-rose-50 text-rose-700">
                    <AlertCircle className="h-7 w-7" />
                  </div>
                  <div className="space-y-1.5">
                    <h2 className="text-xl font-bold text-zinc-950">Verification Incomplete</h2>
                    <p className="text-xs leading-relaxed text-zinc-600">{paymentStatusError}</p>
                  </div>
                  <div className="flex flex-col gap-2">
                    <button
                      onClick={() => {
                        setAuthModalOpen(true);
                      }}
                      className="w-full rounded-lg bg-teal-700 py-2.5 text-sm font-semibold text-white hover:bg-teal-800"
                    >
                      Sign In &amp; Check My Tickets
                    </button>
                    <button
                      onClick={() => setCurrentView('events')}
                      className="w-full py-2 text-xs text-zinc-600 hover:text-zinc-900"
                    >
                      Back to Events
                    </button>
                  </div>
                </div>
              ) : paymentStatusData?.status === 'PAID' ? (
                <>
                  <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-teal-200 bg-teal-50 text-teal-700">
                    <CheckCircle2 className="h-8 w-8" />
                  </div>

                  <div className="space-y-2">
                    <h2 className="text-2xl font-bold text-zinc-950">Payment Confirmed!</h2>
                    <p className="text-xs text-zinc-600">
                      Your ticket passes have been generated and emailed to your inbox.
                    </p>
                  </div>

                  {paymentStatusData?.order && (
                    <div className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50 p-4 text-left font-mono text-xs">
                      <div className="flex justify-between text-zinc-600">
                        <span>Order Reference</span>
                        <span className="text-zinc-950">{paymentStatusData.order.payment_reference}</span>
                      </div>
                      <div className="flex justify-between text-zinc-600">
                        <span>Tickets Issued</span>
                        <span className="font-bold text-teal-800">
                          {paymentStatusData.tickets?.length || 0} Passes
                        </span>
                      </div>
                    </div>
                  )}

                  <button
                    onClick={() => setCurrentView('my-tickets')}
                    className="w-full rounded-lg bg-teal-700 py-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-teal-800"
                  >
                    View My Tickets &amp; QR Codes
                  </button>
                </>
              ) : (
                <div className="space-y-4">
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-amber-200 bg-amber-50 text-amber-700">
                    <AlertCircle className="h-7 w-7" />
                  </div>
                  <div className="space-y-1.5">
                    <h2 className="text-xl font-bold text-zinc-950">
                      Order Status: {paymentStatusData?.status || 'PENDING'}
                    </h2>
                    <p className="text-xs leading-relaxed text-zinc-600">
                      We have not confirmed a completed payment for this order yet. Check My Tickets shortly or return to browse events.
                    </p>
                  </div>
                  <button
                    onClick={() => setCurrentView('my-tickets')}
                    className="w-full rounded-lg bg-teal-700 py-2.5 text-sm font-semibold text-white hover:bg-teal-800"
                  >
                    Go to My Tickets
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      <footer className={role === 'ADMIN' ? 'border-t border-slate-200 bg-white' : 'border-t border-zinc-200 bg-white'}>
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-6 text-xs text-zinc-600 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <span className="font-semibold text-zinc-800">
            {role === 'ADMIN' ? 'TicketWave Admin Console' : 'TicketWave'}
          </span>
          <span>
            {role === 'ADMIN' ? 'Platform oversight, moderation & audit trails.' : 'Secure ticketing for events that matter.'}
          </span>
        </div>
      </footer>

      {/* MODALS */}
      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={(u, t) => handleAuthSuccess(u, t)}
      />

      {role !== 'ADMIN' && activeEventDetail && (
        <CheckoutModal
          isOpen={checkoutModalOpen}
          onClose={() => setCheckoutModalOpen(false)}
          event={activeEventDetail}
          selectedTickets={selectedCheckoutItems}
          user={user}
          token={userToken}
          onRequireAuth={() => {
            setCheckoutModalOpen(false);
            setAuthModalOpen(true);
          }}
          onOrderComplete={() => {
            fetchEvents();
            fetchMyTickets();
            fetchMyOrders();
            setMyTicketsTab('tickets');
            setCurrentView('my-tickets');
          }}
        />
      )}

      {role !== 'ADMIN' && (
        <OrganizerCreateEventModal
          isOpen={createEventModalOpen}
          onClose={() => {
            setCreateEventModalOpen(false);
            setEditingEvent(null);
          }}
          token={userToken}
          editingEvent={editingEvent}
          onAuthExpired={() => handleAuthExpired('Your session expired. Please sign in again.')}
          onSuccess={() => {
            fetchEvents();
            if (currentView === 'organizer-dashboard') fetchOrganizerData();
          }}
        />
      )}

      <AttendeeRosterModal
        isOpen={Boolean(rosterEvent)}
        onClose={() => setRosterEvent(null)}
        eventId={rosterEvent?.id || null}
        eventTitle={rosterEvent?.title || ''}
        token={userToken}
        onAuthExpired={() => handleAuthExpired('Your session expired. Please sign in again.')}
      />

      <RefundModal
        isOpen={refundModalOpen}
        onClose={() => setRefundModalOpen(false)}
        order={orderToRefund}
        token={userToken}
        onAuthExpired={() => handleAuthExpired('Your session expired. Please sign in again.')}
        onSuccess={() => {
          if (currentView === 'organizer-dashboard') fetchOrganizerData();
        }}
      />
    </div>
  );
}
