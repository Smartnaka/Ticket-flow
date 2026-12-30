import {
  AlertCircle,
  ArrowLeft,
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
  ShieldCheck,
  Ticket,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';

import { AttendeeRosterModal } from './components/AttendeeRosterModal';
import { AuthModal } from './components/AuthModal';
import { CheckoutModal } from './components/CheckoutModal';
import { EventCard } from './components/EventCard';
import { Navbar } from './components/Navbar';
import { OrganizerCreateEventModal } from './components/OrganizerCreateEventModal';
import { OrganizerScanner } from './components/OrganizerScanner';
import { OrganizerTicketTierManager } from './components/OrganizerTicketTierManager';
import { RefundModal } from './components/RefundModal';
import { SandboxPaymentView } from './components/SandboxPaymentView';
import { TicketCard } from './components/TicketCard';
import { useAuth } from './context/AuthContext';
import { Event, EventStatus, Order, Ticket as TicketTypeItem, User, UserRole } from './types';
import { resolveEventCover } from './utils/eventMedia';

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
  PAID: 'bg-[var(--success-soft)] text-[var(--success)]',
  PENDING: 'bg-[var(--info-soft)] text-[var(--info)]',
  REFUNDED: 'bg-[var(--surface-alt)] text-[var(--text-muted)]',
  CANCELLED: 'bg-[var(--danger-soft)] text-[var(--danger)]',
  EXPIRED: 'bg-[var(--danger-soft)] text-[var(--danger)]',
};

const EVENT_STATUS_STYLES: Record<EventStatus, string> = {
  PUBLISHED: 'border-[var(--success)]/30 bg-[var(--success-soft)] text-[var(--success)]',
  DRAFT: 'border-[var(--line)] bg-[var(--surface-alt)] text-[var(--text-muted)]',
  COMPLETED: 'border-[var(--info)]/30 bg-[var(--info-soft)] text-[var(--info)]',
  CANCELLED: 'border-[var(--danger)]/30 bg-[var(--danger-soft)] text-[var(--danger)]',
};

const CATEGORIES = [
  'All',
  'Technology & AI',
  'Music & Concerts',
  'Business & Finance',
  'Arts & Culture',
  'Sports',
];

function formatOrderStatus(status: string): string {
  const s = (status || '').toLowerCase();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : 'Unknown';
}

export default function App() {
  const { firebaseUser, authReady, signOutUser, getIdToken } = useAuth();
  const [role, setRole] = useState<UserRole>('CUSTOMER');
  const [currentView, setCurrentView] = useState('events');
  const [user, setUser] = useState<User | null>(null);
  const [userToken, setUserToken] = useState<string | null>(null);
  const [sandboxPayment, setSandboxPayment] = useState<{ order: Order; provider: string } | null>(null);

  const [globalNotice, setGlobalNotice] = useState<{
    type: 'error' | 'info' | 'success';
    message: string;
  } | null>(null);

  const [events, setEvents] = useState<Event[]>([]);
  const [eventsError, setEventsError] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeEventDetail, setActiveEventDetail] = useState<any | null>(null);
  const [detailBannerFailed, setDetailBannerFailed] = useState(false);

  const [selectedQuantities, setSelectedQuantities] = useState<Record<string, number>>({});

  const [myTicketsTab, setMyTicketsTab] = useState<'tickets' | 'orders'>('tickets');
  const [myTickets, setMyTickets] = useState<TicketTypeItem[]>([]);
  const [myOrders, setMyOrders] = useState<CustomerOrderRow[]>([]);
  const [myTicketsError, setMyTicketsError] = useState('');
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [cancellingOrderId, setCancellingOrderId] = useState<string | null>(null);

  const [adminEvents, setAdminEvents] = useState<any[]>([]);
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminError, setAdminError] = useState('');
  const [adminActionId, setAdminActionId] = useState<string | null>(null);
  const [adminTransactions, setAdminTransactions] = useState<any[]>([]);
  const [adminTransactionsLoading, setAdminTransactionsLoading] = useState(false);
  const [adminTransactionQuery, setAdminTransactionQuery] = useState('');

  const [organizerAnalytics, setOrganizerAnalytics] = useState<any | null>(null);
  const [organizerEvents, setOrganizerEvents] = useState<OrganizerEventRow[]>([]);
  const [organizerError, setOrganizerError] = useState('');
  const [updatingEventId, setUpdatingEventId] = useState<string | null>(null);
  const [confirmDeleteEventId, setConfirmDeleteEventId] = useState<string | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [createEventModalOpen, setCreateEventModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<OrganizerEventRow | null>(null);
  const [rosterEvent, setRosterEvent] = useState<{ id: string; title: string } | null>(null);
  const [ticketTierEvent, setTicketTierEvent] = useState<OrganizerEventRow | null>(null);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [checkoutModalOpen, setCheckoutModalOpen] = useState(false);
  const [resumeCheckoutAfterAuth, setResumeCheckoutAfterAuth] = useState(false);
  const [refundModalOpen, setRefundModalOpen] = useState(false);
  const [orderToRefund, setOrderToRefund] = useState<Order | null>(null);

  const [paymentStatusRef, setPaymentStatusRef] = useState<string | null>(null);
  const [paymentStatusData, setPaymentStatusData] = useState<any | null>(null);
  const [paymentStatusLoading, setPaymentStatusLoading] = useState(false);
  const [paymentStatusError, setPaymentStatusError] = useState('');

  const clearLocalSession = useCallback(() => {
    localStorage.removeItem('tw_auth_token');
    setUser(null);
    setUserToken(null);
    setSandboxPayment(null);
    setRole('CUSTOMER');
    setMyTickets([]);
    setMyOrders([]);
    setOrganizerEvents([]);
    setOrganizerAnalytics(null);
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
        const normalizedRole: UserRole = data.user.role === 'ADMIN' ? 'ADMIN' : data.user.role === 'ORGANIZER' ? 'ORGANIZER' : 'CUSTOMER';
        setUser({ ...(data.user as User), role: normalizedRole });
        setUserToken(idToken);
        setRole(normalizedRole);
      } catch (err: any) {
        if (!cancelled) {
          console.error('Firebase session sync failed:', err);
          setGlobalNotice({
            type: 'error',
            message: err?.message || 'Unable to verify your Google session. Sign in again.',
          });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authReady, firebaseUser, getIdToken, clearLocalSession]);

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
        handleAuthExpired('Your session expired. Sign in to view your tickets.');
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
        handleAuthExpired('Your session expired. Sign in to view your orders.');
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

  const fetchAdminEvents = useCallback(async () => {
    if (!userToken || role !== 'ADMIN') return;
    setAdminLoading(true);
    setAdminError('');
    try {
      const res = await fetch('/api/admin/events', {
        headers: { Authorization: `Bearer ${userToken}` },
      });
      const data = await res.json().catch(() => null);
      if (res.status === 401) {
        handleAuthExpired('Your admin session expired. Sign in again.');
        return;
      }
      if (!res.ok) throw new Error(data?.error || 'Could not load platform events.');
      setAdminEvents(Array.isArray(data) ? data : []);
    } catch (err: any) {
      setAdminError(err?.message || 'Could not load platform events.');
    } finally {
      setAdminLoading(false);
    }
  }, [userToken, role, handleAuthExpired]);

  const fetchAdminTransactions = useCallback(async () => {
    if (!userToken || role !== 'ADMIN') return;
    setAdminTransactionsLoading(true);
    try {
      const params = new URLSearchParams({ limit: '200' });
      if (adminTransactionQuery.trim()) params.set('q', adminTransactionQuery.trim());
      const res = await fetch(`/api/admin/transactions?${params.toString()}`, {
        headers: { Authorization: `Bearer ${userToken}` },
      });
      const data = await res.json().catch(() => null);
      if (res.status === 401) {
        handleAuthExpired('Your admin session expired. Sign in again.');
        return;
      }
      if (!res.ok) throw new Error(data?.error || 'Could not load transactions.');
      setAdminTransactions(Array.isArray(data?.transactions) ? data.transactions : []);
    } catch (err: any) {
      setAdminError(err?.message || 'Could not load transactions.');
    } finally {
      setAdminTransactionsLoading(false);
    }
  }, [userToken, role, adminTransactionQuery, handleAuthExpired]);

  const moderateAdminEvent = async (event: any) => {
    const action = event.status === 'DRAFT' && !event.is_published ? 'restore' : 'disable';
    const reason = window.prompt(action === 'disable'
      ? 'Why are you disabling this event? (10–500 characters)'
      : 'Why are you restoring this event? (10–500 characters)');
    if (reason === null) return;
    if (reason.trim().length < 10 || reason.trim().length > 500) {
      setAdminError('Enter a moderation reason between 10 and 500 characters.');
      return;
    }
    setAdminActionId(event.id);
    setAdminError('');
    try {
      const res = await fetch(`/api/admin/events/${encodeURIComponent(event.id)}/moderation`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userToken}` },
        body: JSON.stringify({ action, reason: reason.trim(), ...(action === 'restore' ? { restore_status: 'PUBLISHED' } : {}) }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Moderation action failed.');
      await fetchAdminEvents();
      setGlobalNotice({ type: 'success', message: action === 'disable' ? 'Event removed from public discovery.' : 'Event restored to public discovery.' });
    } catch (err: any) {
      setAdminError(err?.message || 'Moderation action failed.');
    } finally {
      setAdminActionId(null);
    }
  };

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
        handleAuthExpired('Your session expired. Sign in to access Host Studio.');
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

  useEffect(() => {
    fetchEvents();
  }, [fetchEvents]);

  useEffect(() => {
    if (currentView === 'my-tickets') {
      fetchMyTickets();
      fetchMyOrders();
    }
    if (currentView === 'organizer-dashboard') {
      fetchOrganizerData();
    }
    if (currentView === 'admin-dashboard' && role === 'ADMIN') {
      fetchAdminEvents();
      fetchAdminTransactions();
    }
  }, [currentView, role, fetchMyTickets, fetchMyOrders, fetchOrganizerData, fetchAdminEvents, fetchAdminTransactions]);

  useEffect(() => {
    if (!authReady) return;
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
  }, [authReady, firebaseUser, getIdToken]);

  const handleAuthSuccess = (userData: User, token: string) => {
    const normalizedRole: UserRole = userData.role === 'ADMIN' ? 'ADMIN' : userData.role === 'ORGANIZER' ? 'ORGANIZER' : 'CUSTOMER';
    setUser({ ...userData, role: normalizedRole });
    setUserToken(token);
    setRole(normalizedRole);
    setGlobalNotice(null);

    // Preserve the customer's selected tickets and return them to checkout after sign-in.
    if (resumeCheckoutAfterAuth && normalizedRole === 'CUSTOMER') {
      setResumeCheckoutAfterAuth(false);
      setCurrentView('event-detail');
      setCheckoutModalOpen(true);
      return;
    }

    setResumeCheckoutAfterAuth(false);
    setCurrentView(normalizedRole === 'ADMIN' ? 'admin-dashboard' : normalizedRole === 'ORGANIZER' ? 'organizer-dashboard' : 'events');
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

  const handleRoleSwitch = async (nextRole: 'CUSTOMER' | 'ORGANIZER') => {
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
        handleAuthExpired('Your session expired. Sign in again.');
        return;
      }
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.user) {
        throw new Error(data?.error || 'Could not update account mode.');
      }
      setUser(data.user);
      setUserToken(freshToken);
      setRole(data.user.role);
      setSandboxPayment(null);
      setCheckoutModalOpen(false);
      setGlobalNotice({
        type: 'success',
        message:
          nextRole === 'ORGANIZER'
            ? 'Host Studio enabled. You can now publish and manage events.'
            : 'Switched to Attend events view.',
      });
      setCurrentView(nextRole === 'ORGANIZER' ? 'organizer-dashboard' : 'events');
    } catch (err: any) {
      setGlobalNotice({ type: 'error', message: err?.message || 'Could not update account mode.' });
    }
  };

  const handleEventClick = async (slug: string) => {
    setDetailBannerFailed(false);
    try {
      const res = await fetch(`/api/events/${encodeURIComponent(slug)}`, {
        headers: userToken ? { Authorization: `Bearer ${userToken}` } : {},
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) {
        setActiveEventDetail(null);
        setCurrentView('event-detail');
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
      window.scrollTo({ top: 0, behavior: 'smooth' });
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

  const handleEventStatusChange = async (eventId: string, nextStatus: EventStatus) => {
    if (!userToken) return;
    setUpdatingEventId(eventId);
    setOrganizerError('');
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
        handleAuthExpired('Your session expired. Sign in again.');
        return;
      }
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Could not update event status.');
      await Promise.all([fetchOrganizerData(), fetchEvents()]);
    } catch (err: any) {
      setOrganizerError(err?.message || 'Could not update event status.');
    } finally {
      setUpdatingEventId(null);
    }
  };

  const handleDeleteEvent = async (eventId: string) => {
    if (!userToken) return;
    setUpdatingEventId(eventId);
    setOrganizerError('');
    try {
      const res = await fetch(`/api/events/${encodeURIComponent(eventId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${userToken}` },
      });
      if (res.status === 401) {
        handleAuthExpired('Your session expired. Sign in again.');
        return;
      }
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Could not delete event.');
      setConfirmDeleteEventId(null);
      await Promise.all([fetchOrganizerData(), fetchEvents()]);
      setGlobalNotice({ type: 'success', message: 'Event deleted.' });
    } catch (err: any) {
      setOrganizerError(err?.message || 'Could not delete event.');
      setConfirmDeleteEventId(null);
    } finally {
      setUpdatingEventId(null);
    }
  };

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
        handleAuthExpired('Your session expired. Sign in again.');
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

  const selectedCheckoutItems = Array.isArray(activeEventDetail?.ticket_types)
    ? activeEventDetail.ticket_types
        .filter((tt: any) => (selectedQuantities[tt.id] || 0) > 0)
        .map((tt: any) => ({
          ticketType: tt,
          quantity: selectedQuantities[tt.id],
        }))
    : [];

  const totalSelectedTicketsCount = selectedCheckoutItems.reduce(
    (s: number, i: any) => s + i.quantity,
    0
  );
  const selectedSubtotalKobo = selectedCheckoutItems.reduce(
    (s: number, i: any) => s + i.ticketType.price_kobo * i.quantity,
    0
  );

  const featuredEvent = events.length > 0 ? events[0] : null;
  const remainingEvents = events.length > 1 ? events.slice(1) : [];
  const detailCoverSrc = activeEventDetail ? resolveEventCover(activeEventDetail) : '';

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--text)]">
      <Navbar
        currentRole={role}
        currentView={currentView}
        onNavigate={(view) => {
          setGlobalNotice(null);

          if (view === 'my-tickets') {
            if (!user || !userToken) {
              setAuthModalOpen(true);
              return;
            }
            if (role !== 'CUSTOMER') {
              setGlobalNotice({
                type: 'info',
                message: 'Switch to Attend events mode to access your tickets and orders.',
              });
              return;
            }
          }

          setCurrentView(view);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenAuthModal={() => setAuthModalOpen(true)}
        onRoleSwitch={handleRoleSwitch}
        user={user}
        onLogout={handleLogout}
      />

      {globalNotice && (
        <div className="mx-auto mt-4 w-full max-w-7xl px-4 sm:px-6 lg:px-8">
          <div
            role="status"
            className={`flex items-center justify-between gap-3 rounded-[var(--radius-md)] px-4 py-3 text-sm font-medium ${
              globalNotice.type === 'error'
                ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                : globalNotice.type === 'success'
                ? 'bg-[var(--success-soft)] text-[var(--success)]'
                : 'bg-[var(--info-soft)] text-[var(--info)]'
            }`}
          >
            <span>{globalNotice.message}</span>
            <button
              type="button"
              onClick={() => setGlobalNotice(null)}
              aria-label="Dismiss notice"
              className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-[var(--radius-sm)] transition-colors hover:bg-black/5"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      <main className="flex-1">
        {/* PUBLIC EVENTS PROGRAMME */}
        {currentView === 'events' && (
          <div className="animate-view-enter mx-auto max-w-7xl space-y-12 px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
            {/* Asymmetric opener: headline + search on left, lead featured event on right */}
            <section className="grid grid-cols-1 items-start gap-10 lg:grid-cols-12 lg:gap-12">
              <div className="space-y-8 lg:col-span-6 lg:pt-4">
                <div className="space-y-4">
                  <h1 className="font-display text-4xl font-bold leading-[1.1] tracking-[-0.025em] text-[var(--text)] sm:text-5xl lg:text-[3.35rem]">
                    Seats to the events worth{' '}
                    <span className="ticket-stub-mark">showing up</span> for.
                  </h1>
                  <p className="max-w-[46ch] text-base leading-relaxed text-[var(--text-muted)]">
                    Browse concerts, conferences, and local gatherings. Buy official passes with instant QR codes and keep every receipt in one place.
                  </p>
                </div>

                {/* Search & category filters directly on the open canvas */}
                <div className="space-y-4">
                  <div className="relative max-w-md">
                    <Search
                      className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-[var(--text-muted)]"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      aria-label="Search events"
                      placeholder="Search events, venues, or cities"
                      className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--line-strong)] bg-[var(--surface)] py-2.5 pl-10 pr-4 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)]"
                    />
                  </div>

                  <div
                    className="flex flex-wrap gap-2"
                    role="group"
                    aria-label="Filter events by category"
                  >
                    {CATEGORIES.map((cat) => {
                      const active = selectedCategory === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setSelectedCategory(cat)}
                          className={`min-h-[38px] whitespace-nowrap rounded-[var(--radius-sm)] px-3.5 py-1.5 text-sm font-medium transition-colors duration-150 ${
                            active
                              ? 'bg-[var(--text)] text-white'
                              : 'bg-[var(--surface-alt)] text-[var(--text)] hover:bg-[var(--line)]'
                          }`}
                        >
                          {cat}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="lg:col-span-6">
                {featuredEvent ? (
                  <EventCard
                    event={featuredEvent}
                    onClick={handleEventClick}
                    featured
                  />
                ) : (
                  <div className="flex min-h-[320px] flex-col items-start justify-center space-y-3 rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)] p-8">
                    <Calendar className="h-8 w-8 text-[var(--text-muted)]" aria-hidden="true" />
                    <h2 className="font-display text-2xl font-bold text-[var(--text)]">
                      No matching events
                    </h2>
                    <p className="max-w-sm text-sm text-[var(--text-muted)]">
                      No scheduled events matched your current search or category filter.
                    </p>
                    {(searchQuery || selectedCategory !== 'All') && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setSelectedCategory('All');
                        }}
                        className="mt-1 min-h-[44px] rounded-[var(--radius-md)] border border-[var(--line-strong)] bg-[var(--surface)] px-4 py-2 text-sm font-semibold text-[var(--text)] transition-colors hover:bg-[var(--bg)]"
                      >
                        Clear filters
                      </button>
                    )}
                  </div>
                )}
              </div>
            </section>

            {eventsError && (
              <div
                role="alert"
                className="rounded-[var(--radius-md)] bg-[var(--danger-soft)] p-4 text-sm font-medium text-[var(--danger)]"
              >
                {eventsError}
              </div>
            )}

            {/* Additional programme entries in varied rhythm */}
            {remainingEvents.length > 0 && (
              <section className="space-y-6">
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <h2 className="font-display text-2xl font-bold tracking-tight text-[var(--text)]">
                    More upcoming dates
                  </h2>
                  <p className="text-sm tabular-nums text-[var(--text-muted)]">
                    {remainingEvents.length}{' '}
                    {remainingEvents.length === 1 ? 'listing' : 'listings'}
                  </p>
                </div>

                <div
                  className={`grid grid-cols-1 gap-6 ${
                    remainingEvents.length === 1 ? 'md:grid-cols-2' : 'md:grid-cols-2 lg:grid-cols-3'
                  }`}
                >
                  {remainingEvents.map((evt) => (
                    <EventCard key={evt.id} event={evt} onClick={handleEventClick} />
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {/* EVENT DETAIL OR DESIGNED NOT-FOUND VIEW */}
        {currentView === 'event-detail' && !activeEventDetail && (
          <div className="animate-view-enter mx-auto max-w-3xl space-y-6 px-4 py-20 text-left sm:px-6">
            <h1 className="font-display text-4xl font-bold tracking-tight text-[var(--text)]">
              Event not found
            </h1>
            <p className="max-w-[50ch] text-base text-[var(--text-muted)]">
              This listing may have been removed or is no longer open for booking. Return to the programme to browse active dates.
            </p>
            <button
              type="button"
              onClick={() => setCurrentView('events')}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-md)] bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Back to events</span>
            </button>
          </div>
        )}

        {currentView === 'event-detail' && activeEventDetail && (
          <div className="animate-view-enter mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6 lg:px-8">
            <button
              type="button"
              onClick={() => setCurrentView('events')}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[var(--radius-sm)] text-sm font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Back to events</span>
            </button>

            <div className="aspect-[16/9] w-full overflow-hidden rounded-[var(--radius-lg)] bg-[var(--text)] sm:aspect-[21/9]">
              {detailBannerFailed || !detailCoverSrc ? (
                <div className="flex h-full w-full flex-col justify-end bg-[var(--accent)] p-8 text-[var(--accent-ink)]">
                  <span className="font-display text-3xl font-bold sm:text-4xl">
                    {activeEventDetail.title}
                  </span>
                </div>
              ) : (
                <img
                  src={detailCoverSrc}
                  alt={activeEventDetail.title}
                  referrerPolicy="no-referrer"
                  onError={() => setDetailBannerFailed(true)}
                  className="h-full w-full object-cover"
                />
              )}
            </div>

            <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
              <div className="space-y-8 lg:col-span-7">
                <div className="space-y-2.5">
                  <p className="text-sm font-medium text-[var(--text-muted)]">
                    {activeEventDetail.category}
                  </p>
                  <h1 className="font-display text-3xl font-bold leading-tight tracking-tight text-[var(--text)] sm:text-4xl">
                    {activeEventDetail.title}
                  </h1>
                  <p className="text-sm text-[var(--text-muted)]">
                    Hosted by{' '}
                    <span className="font-semibold text-[var(--text)]">
                      {activeEventDetail.organizer_name}
                    </span>
                  </p>
                </div>

                <dl className="grid grid-cols-1 gap-6 bg-[var(--surface)] p-6 sm:grid-cols-2 rounded-[var(--radius-lg)] border border-[var(--line)]">
                  <div className="space-y-1">
                    <dt className="text-xs font-medium text-[var(--text-muted)]">Start date</dt>
                    <dd className="text-base font-semibold tabular-nums text-[var(--text)]">
                      {new Date(activeEventDetail.start_date).toLocaleString('en-NG', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </dd>
                  </div>
                  <div className="space-y-1">
                    <dt className="text-xs font-medium text-[var(--text-muted)]">Venue</dt>
                    <dd className="text-base font-semibold text-[var(--text)]">
                      {activeEventDetail.venue}, {activeEventDetail.city}
                    </dd>
                  </div>
                </dl>

                <div className="space-y-3">
                  <h2 className="font-display text-2xl font-bold text-[var(--text)]">
                    About this event
                  </h2>
                  <p className="max-w-[65ch] whitespace-pre-line text-base leading-relaxed text-[var(--text-muted)]">
                    {activeEventDetail.description}
                  </p>
                </div>
              </div>

              {/* Ticket tier selection ledger */}
              <div className="lg:col-span-5">
                <div className="sticky top-24 space-y-5 rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)] p-6">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-2xl font-bold text-[var(--text)]">Tickets</h2>
                    <Ticket className="h-5 w-5 text-[var(--text-muted)]" aria-hidden="true" />
                  </div>

                  <div className="divide-y divide-[var(--line)]">
                    {(activeEventDetail.ticket_types || []).map((tt: any) => {
                      const qty = selectedQuantities[tt.id] || 0;
                      const remaining = Math.max(
                        0,
                        tt.quantity_available - tt.quantity_sold - tt.quantity_reserved
                      );
                      const maxAllowed = Math.min(remaining, tt.max_per_customer);

                      return (
                        <div key={tt.id} className="space-y-3 py-4 first:pt-0">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 space-y-0.5">
                              <h3 className="text-base font-semibold text-[var(--text)]">{tt.name}</h3>
                              {tt.description && (
                                <p className="text-sm leading-snug text-[var(--text-muted)]">
                                  {tt.description}
                                </p>
                              )}
                            </div>
                            <span className="shrink-0 font-mono text-base font-semibold tabular-nums text-[var(--text)]">
                              {tt.price_kobo === 0
                                ? 'Free'
                                : `₦${(tt.price_kobo / 100).toLocaleString()}`}
                            </span>
                          </div>

                          <div className="flex items-center justify-between gap-3">
                            <span
                              className={`text-sm ${
                                remaining === 0
                                  ? 'font-semibold text-[var(--danger)]'
                                  : 'text-[var(--text-muted)]'
                              }`}
                            >
                              {remaining === 0 ? 'Sold out' : `${remaining} remaining`}
                            </span>

                            <div className="flex items-center gap-1 rounded-[var(--radius-md)] border border-[var(--line)] bg-[var(--bg)] p-0.5">
                              <button
                                type="button"
                                onClick={() => handleQuantityChange(tt.id, -1, maxAllowed)}
                                disabled={qty === 0}
                                aria-label={`Decrease quantity for ${tt.name}`}
                                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-[var(--radius-sm)] bg-[var(--surface)] text-base font-semibold text-[var(--text)] transition-colors hover:bg-[var(--surface-alt)] disabled:opacity-35"
                              >
                                −
                              </button>
                              <span className="w-8 text-center font-mono text-sm font-semibold tabular-nums text-[var(--text)]">
                                {qty}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleQuantityChange(tt.id, 1, maxAllowed)}
                                disabled={qty >= maxAllowed}
                                aria-label={`Increase quantity for ${tt.name}`}
                                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-[var(--radius-sm)] bg-[var(--accent)] text-base font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-35"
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
                    <div className="flex items-baseline justify-between border-t border-[var(--line)] pt-4 text-base">
                      <span className="font-medium text-[var(--text-muted)]">
                        Subtotal ({totalSelectedTicketsCount}{' '}
                        {totalSelectedTicketsCount === 1 ? 'pass' : 'passes'})
                      </span>
                      <span className="font-mono font-bold tabular-nums text-[var(--text)]">
                        {selectedSubtotalKobo === 0
                          ? 'Free'
                          : `₦${(selectedSubtotalKobo / 100).toLocaleString()}`}
                      </span>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      if (!user || !userToken) {
                        setResumeCheckoutAfterAuth(true);
                        setAuthModalOpen(true);
                        return;
                      }
                      if (role !== 'CUSTOMER') {
                        setGlobalNotice({
                          type: 'info',
                          message: 'Switch to Attend events before purchasing a ticket.',
                        });
                        return;
                      }
                      setCheckoutModalOpen(true);
                    }}
                    disabled={totalSelectedTicketsCount === 0}
                    className="min-h-[48px] w-full rounded-[var(--radius-md)] bg-[var(--accent)] px-5 py-3 text-sm font-semibold text-[var(--accent-ink)] transition-colors duration-150 hover:bg-[var(--accent-hover)] disabled:opacity-45"
                  >
                    {totalSelectedTicketsCount === 0
                      ? 'Select at least one ticket'
                      : `Checkout (${totalSelectedTicketsCount} ${
                          totalSelectedTicketsCount === 1 ? 'pass' : 'passes'
                        })`}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* MY TICKETS & ORDERS */}
        {currentView === 'my-tickets' && (
          <div className="animate-view-enter mx-auto max-w-7xl space-y-8 px-4 py-10 sm:px-6 lg:px-8">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="space-y-1">
                <h1 className="font-display text-3xl font-bold tracking-tight text-[var(--text)]">
                  My tickets and orders
                </h1>
                <p className="text-sm text-[var(--text-muted)]">
                  Entrance QR passes, order history, and itemized receipts.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <div className="inline-flex rounded-[var(--radius-md)] border border-[var(--line)] bg-[var(--surface)] p-1">
                  <button
                    type="button"
                    aria-pressed={myTicketsTab === 'tickets'}
                    onClick={() => setMyTicketsTab('tickets')}
                    className={`min-h-[38px] rounded-[var(--radius-sm)] px-3.5 py-1.5 text-sm font-medium transition-colors ${
                      myTicketsTab === 'tickets'
                        ? 'bg-[var(--text)] text-white'
                        : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    Tickets ({myTickets.length})
                  </button>
                  <button
                    type="button"
                    aria-pressed={myTicketsTab === 'orders'}
                    onClick={() => setMyTicketsTab('orders')}
                    className={`min-h-[38px] rounded-[var(--radius-sm)] px-3.5 py-1.5 text-sm font-medium transition-colors ${
                      myTicketsTab === 'orders'
                        ? 'bg-[var(--text)] text-white'
                        : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    Orders ({myOrders.length})
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    fetchMyTickets();
                    fetchMyOrders();
                  }}
                  aria-label="Refresh tickets and orders"
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-md)] border border-[var(--line)] bg-[var(--surface)] text-[var(--text)] transition-colors hover:bg-[var(--surface-alt)]"
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {myTicketsError && (
              <div
                role="alert"
                className="rounded-[var(--radius-md)] bg-[var(--danger-soft)] p-4 text-sm font-medium text-[var(--danger)]"
              >
                {myTicketsError}
              </div>
            )}

            {myTicketsTab === 'tickets' ? (
              myTickets.length === 0 ? (
                <div className="space-y-4 rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)] px-6 py-16 text-center">
                  <Ticket className="mx-auto h-9 w-9 text-[var(--text-muted)]" aria-hidden="true" />
                  <p className="text-base font-semibold text-[var(--text)]">No active tickets yet</p>
                  <p className="text-sm text-[var(--text-muted)]">
                    Passes you buy will show up here with entrance QR codes.
                  </p>
                  <button
                    type="button"
                    onClick={() => setCurrentView('events')}
                    className="min-h-[44px] rounded-[var(--radius-md)] bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)]"
                  >
                    Browse events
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
              <div className="space-y-4 rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)] px-6 py-16 text-center">
                <Receipt className="mx-auto h-9 w-9 text-[var(--text-muted)]" aria-hidden="true" />
                <p className="text-base font-semibold text-[var(--text)]">No orders yet</p>
                <button
                  type="button"
                  onClick={() => setCurrentView('events')}
                  className="min-h-[44px] rounded-[var(--radius-md)] bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)]"
                >
                  Browse events
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {myOrders.map((ord) => {
                  const isExpanded = expandedOrderId === ord.id;
                  const statusClass =
                    ORDER_STATUS_STYLES[ord.status] ||
                    'bg-[var(--surface-alt)] text-[var(--text-muted)]';

                  return (
                    <article
                      key={ord.id}
                      className="overflow-hidden rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)]"
                    >
                      <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <h2 className="truncate font-display text-lg font-bold text-[var(--text)]">
                              {ord.event_title}
                            </h2>
                            <span
                              className={`rounded-[var(--radius-sm)] px-2.5 py-0.5 text-xs font-semibold ${statusClass}`}
                            >
                              {formatOrderStatus(ord.status)}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-[var(--text-muted)]">
                            <span className="font-mono text-xs">{ord.id}</span>
                            <span className="tabular-nums">
                              {new Date(ord.created_at).toLocaleString()}
                            </span>
                            {ord.event_venue && <span>{ord.event_venue}</span>}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-3 sm:shrink-0">
                          <span className="font-mono text-base font-bold tabular-nums text-[var(--text)]">
                            {ord.total_kobo === 0
                              ? 'Free'
                              : `₦${(ord.total_kobo / 100).toLocaleString()}`}
                          </span>

                          {ord.status === 'PENDING' && (
                            <button
                              type="button"
                              onClick={() => handleCancelOrder(ord.id)}
                              disabled={cancellingOrderId === ord.id}
                              className="min-h-[40px] rounded-[var(--radius-md)] bg-[var(--danger-soft)] px-3.5 py-1.5 text-sm font-semibold text-[var(--danger)] transition-opacity hover:opacity-90 disabled:opacity-50"
                            >
                              {cancellingOrderId === ord.id ? 'Cancelling...' : 'Cancel hold'}
                            </button>
                          )}

                          <button
                            type="button"
                            aria-expanded={isExpanded}
                            onClick={() => setExpandedOrderId(isExpanded ? null : ord.id)}
                            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--line)] bg-[var(--surface)] px-3.5 py-1.5 text-sm font-medium text-[var(--text)] transition-colors hover:bg-[var(--bg)]"
                          >
                            <Receipt className="h-4 w-4" aria-hidden="true" />
                            <span>Receipt</span>
                            {isExpanded ? (
                              <ChevronUp className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <ChevronDown className="h-4 w-4" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="space-y-5 bg-[var(--bg)] p-5 text-sm">
                          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                            <div>
                              <dt className="text-xs font-medium text-[var(--text-muted)]">
                                Reference
                              </dt>
                              <dd className="font-mono text-xs text-[var(--text)]">
                                {ord.payment_reference}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-xs font-medium text-[var(--text-muted)]">
                                Attendee
                              </dt>
                              <dd className="text-[var(--text)]">
                                {ord.customer_name} ({ord.customer_email})
                              </dd>
                            </div>
                            <div>
                              <dt className="text-xs font-medium text-[var(--text-muted)]">
                                Payment
                              </dt>
                              <dd className="text-[var(--text)]">
                                {ord.total_kobo === 0
                                  ? 'Free registration'
                                  : ord.payment_provider
                                  ? `${ord.payment_provider} (${formatOrderStatus(
                                      ord.payment_status || ord.status
                                    )})`
                                  : formatOrderStatus(ord.status)}
                              </dd>
                            </div>
                          </dl>

                          {Array.isArray(ord.items) && ord.items.length > 0 && (
                            <div className="overflow-x-auto rounded-[var(--radius-md)] border border-[var(--line)] bg-[var(--surface)]">
                              <table className="w-full text-left text-sm">
                                <thead className="border-b border-[var(--line)] text-xs font-semibold text-[var(--text-muted)]">
                                  <tr>
                                    <th className="px-4 py-2.5">Ticket tier</th>
                                    <th className="px-4 py-2.5 text-center">Qty</th>
                                    <th className="px-4 py-2.5 text-right">Unit price</th>
                                    <th className="px-4 py-2.5 text-right">Line total</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-[var(--line)]">
                                  {ord.items.map((item) => (
                                    <tr key={item.id}>
                                      <td className="px-4 py-2.5 font-medium text-[var(--text)]">
                                        {item.ticket_type_name}
                                      </td>
                                      <td className="px-4 py-2.5 text-center font-mono tabular-nums text-[var(--text-muted)]">
                                        {item.quantity}
                                      </td>
                                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[var(--text-muted)]">
                                        {item.unit_price_kobo === 0
                                          ? 'Free'
                                          : `₦${(item.unit_price_kobo / 100).toLocaleString()}`}
                                      </td>
                                      <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-[var(--text)]">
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

                          <div className="ml-auto max-w-xs space-y-1.5 text-sm">
                            <div className="flex justify-between text-[var(--text-muted)]">
                              <span>Subtotal</span>
                              <span className="font-mono tabular-nums">
                                ₦{(ord.subtotal_kobo / 100).toLocaleString()}
                              </span>
                            </div>
                            <div className="flex justify-between text-[var(--text-muted)]">
                              <span>Platform fee</span>
                              <span className="font-mono tabular-nums">
                                ₦{(ord.platform_fee_kobo / 100).toLocaleString()}
                              </span>
                            </div>
                            <div className="flex justify-between text-[var(--text-muted)]">
                              <span>Processing fee</span>
                              <span className="font-mono tabular-nums">
                                ₦{(ord.processing_fee_kobo / 100).toLocaleString()}
                              </span>
                            </div>
                            <div className="flex justify-between border-t border-[var(--line)] pt-2 text-base font-bold text-[var(--text)]">
                              <span>Total</span>
                              <span className="font-mono tabular-nums">
                                {ord.total_kobo === 0
                                  ? 'Free'
                                  : `₦${(ord.total_kobo / 100).toLocaleString()}`}
                              </span>
                            </div>
                          </div>

                          {ord.status === 'PAID' && ord.tickets && ord.tickets.length > 0 && (
                            <div className="flex justify-end">
                              <button
                                type="button"
                                onClick={() => setMyTicketsTab('tickets')}
                                className="inline-flex min-h-[40px] items-center gap-2 rounded-[var(--radius-md)] bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)]"
                              >
                                <QrCode className="h-4 w-4" aria-hidden="true" />
                                <span>
                                  View {ord.tickets.length} QR{' '}
                                  {ord.tickets.length === 1 ? 'pass' : 'passes'}
                                </span>
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* HOST STUDIO */}
        {currentView === 'organizer-dashboard' && (
          <div className="animate-view-enter mx-auto max-w-7xl space-y-10 px-4 py-10 sm:px-6 lg:px-8">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div className="space-y-1">
                <h1 className="font-display text-3xl font-bold tracking-tight text-[var(--text)]">
                  Host Studio
                </h1>
                <p className="text-sm text-[var(--text-muted)]">
                  Manage event listings, attendee rosters, sales, and door check-ins.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  aria-pressed={scannerOpen}
                  onClick={() => setScannerOpen(!scannerOpen)}
                  className={`inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-md)] border px-4 py-2 text-sm font-semibold transition-colors ${
                    scannerOpen
                      ? 'border-[var(--text)] bg-[var(--text)] text-white'
                      : 'border-[var(--line)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-alt)]'
                  }`}
                >
                  <QrCode className="h-4 w-4" aria-hidden="true" />
                  <span>{scannerOpen ? 'Close scanner' : 'Check-in scanner'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setEditingEvent(null);
                    setCreateEventModalOpen(true);
                  }}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-md)] bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)]"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Create event</span>
                </button>
              </div>
            </div>

            {organizerError && (
              <div
                role="alert"
                className="rounded-[var(--radius-md)] bg-[var(--danger-soft)] p-4 text-sm font-medium text-[var(--danger)]"
              >
                {organizerError}
              </div>
            )}

            {scannerOpen && (
              <OrganizerScanner
                token={userToken}
                onAuthExpired={() => handleAuthExpired('Your session expired. Sign in again.')}
              />
            )}

            {/* Open typographic ledger of metrics */}
            {organizerAnalytics && (
              <dl className="grid grid-cols-2 gap-x-6 gap-y-6 rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)] p-6 sm:grid-cols-3 lg:grid-cols-6">
                <div className="space-y-1">
                  <dt className="text-xs font-medium text-[var(--text-muted)]">Total revenue</dt>
                  <dd className="font-mono text-xl font-bold tabular-nums text-[var(--text)]">
                    ₦{((organizerAnalytics.total_revenue_kobo || 0) / 100).toLocaleString()}
                  </dd>
                </div>
                <div className="space-y-1">
                  <dt className="text-xs font-medium text-[var(--text-muted)]">Tickets sold</dt>
                  <dd className="font-mono text-xl font-bold tabular-nums text-[var(--text)]">
                    {organizerAnalytics.tickets_sold || 0}
                  </dd>
                </div>
                <div className="space-y-1">
                  <dt className="text-xs font-medium text-[var(--text-muted)]">Stock remaining</dt>
                  <dd className="font-mono text-xl font-bold tabular-nums text-[var(--info)]">
                    {organizerAnalytics.tickets_remaining || 0}
                  </dd>
                </div>
                <div className="space-y-1">
                  <dt className="text-xs font-medium text-[var(--text-muted)]">Checked in</dt>
                  <dd className="font-mono text-xl font-bold tabular-nums text-[var(--success)]">
                    {organizerAnalytics.total_attendees_scanned || 0}
                  </dd>
                </div>
                <div className="space-y-1">
                  <dt className="text-xs font-medium text-[var(--text-muted)]">Conversion</dt>
                  <dd className="font-mono text-xl font-bold tabular-nums text-[var(--text)]">
                    {organizerAnalytics.conversion_rate || 0}%
                  </dd>
                </div>
                <div className="space-y-1">
                  <dt className="text-xs font-medium text-[var(--text-muted)]">Orders</dt>
                  <dd className="font-mono text-xl font-bold tabular-nums text-[var(--text)]">
                    {organizerAnalytics.total_orders || 0}
                  </dd>
                </div>
              </dl>
            )}

            {/* Events management table */}
            <section className="space-y-4 rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)] p-6">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-xl font-bold text-[var(--text)]">
                  Your events ({organizerEvents.length})
                </h2>
                <button
                  type="button"
                  onClick={fetchOrganizerData}
                  aria-label="Refresh organizer events"
                  className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-[var(--radius-md)] border border-[var(--line)] text-[var(--text)] transition-colors hover:bg-[var(--bg)]"
                >
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              {organizerEvents.length === 0 ? (
                <div className="space-y-3 rounded-[var(--radius-md)] bg-[var(--bg)] py-12 text-center">
                  <Calendar className="mx-auto h-9 w-9 text-[var(--text-muted)]" aria-hidden="true" />
                  <p className="text-base font-semibold text-[var(--text)]">
                    You have not created any events yet.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingEvent(null);
                      setCreateEventModalOpen(true);
                    }}
                    className="min-h-[44px] rounded-[var(--radius-md)] bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)]"
                  >
                    Create your first event
                  </button>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[780px] text-left text-sm">
                    <thead className="border-b border-[var(--line)] text-xs font-semibold text-[var(--text-muted)]">
                      <tr>
                        <th className="py-3 pr-3">Event</th>
                        <th className="p-3">Sales</th>
                        <th className="p-3">Status</th>
                        <th className="p-3 text-right">Revenue</th>
                        <th className="py-3 pl-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--line)]">
                      {organizerEvents.map((evt) => {
                        const totalCap =
                          evt.ticket_types?.reduce((sum, tt) => sum + tt.quantity_available, 0) ||
                          evt.max_capacity ||
                          0;
                        const pct =
                          totalCap > 0 ? Math.min(100, Math.round((evt.sold_count / totalCap) * 100)) : 0;
                        const canDelete =
                          evt.sold_count === 0 && evt.reserved_count === 0 && evt.order_count === 0;
                        const statusStyle =
                          EVENT_STATUS_STYLES[evt.status] ||
                          'border-[var(--line)] bg-[var(--surface-alt)] text-[var(--text-muted)]';

                        return (
                          <tr key={evt.id} className="hover:bg-[var(--bg)]/50">
                            <td className="py-3.5 pr-3">
                              <p className="font-semibold text-[var(--text)]">{evt.title}</p>
                              <p className="text-xs text-[var(--text-muted)]">
                                {new Date(evt.start_date).toLocaleDateString('en-NG', {
                                  day: 'numeric',
                                  month: 'short',
                                  year: 'numeric',
                                })}
                                {', '}
                                {evt.venue}, {evt.city}
                              </p>
                            </td>
                            <td className="p-3">
                              <div className="w-40 space-y-1.5">
                                <div className="flex justify-between font-mono text-xs tabular-nums">
                                  <span className="font-semibold text-[var(--text)]">
                                    {evt.sold_count} / {totalCap}
                                  </span>
                                  <span className="text-[var(--text-muted)]">{pct}%</span>
                                </div>
                                <div className="h-1.5 overflow-hidden rounded-full bg-[var(--surface-alt)]">
                                  <div
                                    className="h-full rounded-full bg-[var(--accent)] transition-transform duration-300"
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                                {evt.reserved_count > 0 && (
                                  <span className="block text-xs text-[var(--info)]">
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
                                onChange={(e) =>
                                  handleEventStatusChange(evt.id, e.target.value as EventStatus)
                                }
                                className={`min-h-[38px] rounded-[var(--radius-sm)] border px-2.5 py-1 text-xs font-semibold ${statusStyle}`}
                              >
                                <option value="PUBLISHED">Published</option>
                                <option value="DRAFT">Draft</option>
                                <option value="COMPLETED">Completed</option>
                                <option value="CANCELLED">Cancelled</option>
                              </select>
                            </td>
                            <td className="p-3 text-right font-mono font-semibold tabular-nums text-[var(--text)]">
                              ₦{(evt.revenue_kobo / 100).toLocaleString()}
                            </td>
                            <td className="py-3 pl-3">
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setRosterEvent({ id: evt.id, title: evt.title })}
                                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--bg)]"
                                >
                                  <Users className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Attendees</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setTicketTierEvent(evt)}
                                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--bg)]"
                                >
                                  <Ticket className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Tickets</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingEvent(evt);
                                    setCreateEventModalOpen(true);
                                  }}
                                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--bg)]"
                                >
                                  <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Edit</span>
                                </button>
                                {confirmDeleteEventId === evt.id ? (
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteEvent(evt.id)}
                                      disabled={updatingEventId === evt.id}
                                      className="min-h-[38px] rounded-[var(--radius-sm)] bg-[var(--danger)] px-2.5 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                                    >
                                      Confirm
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteEventId(null)}
                                      className="min-h-[38px] rounded-[var(--radius-sm)] border border-[var(--line)] px-2.5 py-1.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--bg)]"
                                    >
                                      No
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteEventId(evt.id)}
                                    disabled={!canDelete || updatingEventId === evt.id}
                                    aria-label={`Delete ${evt.title}`}
                                    title={
                                      canDelete
                                        ? 'Delete event'
                                        : 'Events with sold tickets or orders cannot be deleted; change status instead.'
                                    }
                                    className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-[var(--radius-sm)] border border-[var(--line)] bg-[var(--surface)] text-[var(--text-muted)] transition-colors hover:border-[var(--danger)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] disabled:opacity-35"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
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
            </section>

            {/* Recent customer transactions */}
            {Array.isArray(organizerAnalytics?.recent_transactions) &&
              organizerAnalytics.recent_transactions.length > 0 && (
                <section className="space-y-4 rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)] p-6">
                  <h2 className="font-display text-xl font-bold text-[var(--text)]">
                    Recent transactions
                  </h2>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[680px] text-left text-sm">
                      <thead className="border-b border-[var(--line)] text-xs font-semibold text-[var(--text-muted)]">
                        <tr>
                          <th className="py-3 pr-3">Order</th>
                          <th className="p-3">Customer</th>
                          <th className="p-3">Event</th>
                          <th className="p-3 text-right">Amount</th>
                          <th className="p-3">Status</th>
                          <th className="py-3 pl-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--line)]">
                        {organizerAnalytics.recent_transactions.map((ord: Order) => (
                          <tr key={ord.id} className="hover:bg-[var(--bg)]/50">
                            <td className="py-3 pr-3 font-mono text-xs font-medium text-[var(--text)]">
                              {ord.id}
                            </td>
                            <td className="p-3 text-[var(--text)]">{ord.customer_name}</td>
                            <td className="max-w-xs truncate p-3 text-[var(--text-muted)]">
                              {ord.event_title}
                            </td>
                            <td className="p-3 text-right font-mono font-semibold tabular-nums text-[var(--text)]">
                              ₦{(ord.total_kobo / 100).toLocaleString()}
                            </td>
                            <td className="p-3">
                              <span
                                className={`rounded-[var(--radius-sm)] px-2.5 py-0.5 text-xs font-semibold ${
                                  ORDER_STATUS_STYLES[ord.status] ||
                                  'bg-[var(--surface-alt)] text-[var(--text-muted)]'
                                }`}
                              >
                                {formatOrderStatus(ord.status)}
                              </span>
                            </td>
                            <td className="py-3 pl-3 text-right">
                              {ord.status === 'PAID' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOrderToRefund(ord);
                                    setRefundModalOpen(true);
                                  }}
                                  className="min-h-[38px] rounded-[var(--radius-sm)] bg-[var(--danger-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--danger)] transition-opacity hover:opacity-90"
                                >
                                  Refund order
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
          </div>
        )}

        {/* ADMIN OPERATIONS */}
        {currentView === 'admin-dashboard' && role === 'ADMIN' && (
          <div className="animate-view-enter mx-auto max-w-7xl space-y-8 px-4 py-10 sm:px-6 lg:px-8">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-[var(--accent)]">
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" /> Platform operations
                </div>
                <h1 className="font-display text-3xl font-bold tracking-tight text-[var(--text)]">Event monitoring</h1>
                <p className="text-sm text-[var(--text-muted)]">Review every event and respond to reports or suspicious activity. Organizers can still publish without approval.</p>
              </div>
              <button type="button" onClick={fetchAdminEvents} disabled={adminLoading}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-[var(--radius-md)] border border-[var(--line)] px-4 py-2 text-sm font-semibold text-[var(--text)] hover:bg-[var(--surface-alt)] disabled:opacity-50">
                <RefreshCw className={`h-4 w-4 ${adminLoading ? 'animate-spin' : ''}`} /> Refresh
              </button>
            </div>
            {adminError && <div role="alert" className="rounded-[var(--radius-md)] bg-[var(--danger-soft)] p-4 text-sm text-[var(--danger)]">{adminError}</div>}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                ['All events', adminEvents.length],
                ['Published', adminEvents.filter((e) => e.is_published && e.status === 'PUBLISHED').length],
                ['Unpublished', adminEvents.filter((e) => !e.is_published).length],
                ['Paid orders', adminEvents.reduce((sum, e) => sum + (e.paid_order_count || 0), 0)],
              ].map(([label, value]) => (
                <div key={label} className="rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)] p-5">
                  <p className="text-xs font-medium text-[var(--text-muted)]">{label}</p>
                  <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-[var(--text)]">{value}</p>
                </div>
              ))}
            </div>
            <section className="overflow-hidden rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)]">
              <div className="border-b border-[var(--line)] px-5 py-4">
                <h2 className="font-display text-lg font-bold text-[var(--text)]">All platform events</h2>
              </div>
              {adminLoading && adminEvents.length === 0 ? (
                <p className="p-8 text-sm text-[var(--text-muted)]">Loading events…</p>
              ) : adminEvents.length === 0 ? (
                <p className="p-8 text-sm text-[var(--text-muted)]">No events found.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[900px] text-left text-sm">
                    <thead className="border-b border-[var(--line)] bg-[var(--surface-alt)] text-xs text-[var(--text-muted)]">
                      <tr><th className="px-4 py-3">Event</th><th className="p-3">Organizer</th><th className="p-3">Status</th><th className="p-3">Tickets sold</th><th className="p-3">Orders</th><th className="p-3 text-right">Revenue</th><th className="px-4 py-3 text-right">Moderation</th></tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--line)]">
                      {adminEvents.map((event) => {
                        const disabled = event.status === 'DRAFT' && !event.is_published;
                        const locked = event.status === 'CANCELLED' || event.status === 'COMPLETED';
                        return (
                          <tr key={event.id} className="align-top hover:bg-[var(--bg)]/50">
                            <td className="px-4 py-4"><p className="font-semibold text-[var(--text)]">{event.title}</p><p className="mt-1 text-xs text-[var(--text-muted)]">{event.city} · {new Date(event.start_date).toLocaleDateString('en-NG')}</p></td>
                            <td className="p-3 text-[var(--text-muted)]">{event.organizer_name || event.organizer_id}</td>
                            <td className="p-3"><span className="rounded-full bg-[var(--surface-alt)] px-2.5 py-1 text-xs font-semibold text-[var(--text)]">{event.status}{!event.is_published ? ' · Hidden' : ''}</span></td>
                            <td className="p-3 font-mono tabular-nums">{event.sold_count || 0}</td>
                            <td className="p-3 font-mono tabular-nums">{event.order_count || 0}</td>
                            <td className="p-3 text-right font-mono tabular-nums">₦{((event.revenue_kobo || 0) / 100).toLocaleString()}</td>
                            <td className="px-4 py-3 text-right">
                              <button type="button" disabled={locked || adminActionId === event.id || (!disabled && event.status === 'DRAFT')}
                                onClick={() => moderateAdminEvent(event)}
                                className={`min-h-[36px] rounded-[var(--radius-sm)] px-3 py-1.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-40 ${disabled ? 'bg-[var(--success-soft)] text-[var(--success)]' : 'bg-[var(--danger-soft)] text-[var(--danger)]'}`}>
                                {adminActionId === event.id ? 'Saving…' : disabled ? 'Restore' : 'Disable'}
                              </button>
                              {locked && <span className="ml-2 text-xs text-[var(--text-muted)]">Final status</span>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
            <section className="overflow-hidden rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)]">
              <div className="flex flex-col gap-3 border-b border-[var(--line)] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="font-display text-lg font-bold text-[var(--text)]">Transaction monitoring</h2>
                  <p className="mt-1 text-xs text-[var(--text-muted)]">Payment state, refunds and ticket fulfilment. Provider secrets and raw payloads are never exposed.</p>
                </div>
                <div className="flex gap-2">
                  <input value={adminTransactionQuery} onChange={(event) => setAdminTransactionQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') fetchAdminTransactions(); }} placeholder="Search reference, customer or event" aria-label="Search transactions" className="min-h-[40px] min-w-0 rounded-[var(--radius-md)] border border-[var(--line)] bg-[var(--bg)] px-3 text-sm text-[var(--text)] sm:w-72" />
                  <button type="button" onClick={fetchAdminTransactions} disabled={adminTransactionsLoading} className="rounded-[var(--radius-md)] border border-[var(--line)] px-3 text-sm font-semibold disabled:opacity-50">Search</button>
                </div>
              </div>
              {adminTransactionsLoading && adminTransactions.length === 0 ? (
                <p className="p-8 text-sm text-[var(--text-muted)]">Loading transactions…</p>
              ) : adminTransactions.length === 0 ? (
                <p className="p-8 text-sm text-[var(--text-muted)]">No transactions found.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[1120px] text-left text-sm">
                    <thead className="border-b border-[var(--line)] bg-[var(--surface-alt)] text-xs text-[var(--text-muted)]">
                      <tr><th className="px-4 py-3">Customer / event</th><th className="p-3">Reference</th><th className="p-3">Amount</th><th className="p-3">Order</th><th className="p-3">Payment</th><th className="p-3">Refund</th><th className="p-3">Tickets</th><th className="p-3">Created</th><th className="p-3">Actions</th></tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--line)]">
                      {adminTransactions.map((tx) => (
                        <tr key={tx.id} className="align-top hover:bg-[var(--bg)]/50">
                          <td className="px-4 py-3"><p className="font-semibold text-[var(--text)]">{tx.customer_name}</p><p className="text-xs text-[var(--text-muted)]">{tx.customer_email}</p><p className="mt-1 text-xs text-[var(--text-muted)]">{tx.event_title}</p></td>
                          <td className="p-3"><p className="font-mono text-xs">{tx.reference}</p><p className="mt-1 text-xs text-[var(--text-muted)]">{tx.payment_provider || 'No provider'}</p></td>
                          <td className="p-3 whitespace-nowrap font-mono tabular-nums">{tx.currency} {(tx.amount_kobo / 100).toLocaleString()}</td>
                          <td className="p-3"><span className="rounded-full bg-[var(--surface-alt)] px-2 py-1 text-xs font-semibold">{tx.order_status}</span></td>
                          <td className="p-3"><span className="text-xs font-semibold">{tx.payment_status}</span></td>
                          <td className="p-3"><span className="text-xs font-semibold">{tx.refund_status}</span>{tx.refund_amount_kobo > 0 && <p className="text-xs text-[var(--text-muted)]">{tx.currency} {(tx.refund_amount_kobo / 100).toLocaleString()}</p>}</td>
                          <td className="p-3"><span className={tx.fulfillment_status === 'PENDING' ? 'font-semibold text-[var(--danger)]' : 'text-[var(--text)]'}>{tx.ticket_count}/{tx.expected_ticket_count}</span><p className="text-xs text-[var(--text-muted)]">{tx.fulfillment_status}</p></td>
                          <td className="p-3 whitespace-nowrap text-xs text-[var(--text-muted)]">{new Date(tx.created_at).toLocaleString('en-NG')}</td>
                          <td className="p-3">
                            {tx.order_status === 'PAID' && tx.refundable_remaining_kobo > 0 && (
                              <button type="button" onClick={async () => {
                                const reason = window.prompt('Reason for refund (10–500 characters):');
                                if (reason === null) return;
                                if (reason.trim().length < 10 || reason.trim().length > 500) {
                                  setAdminError('Enter a refund reason between 10 and 500 characters.');
                                  return;
                                }
                                const rawAmount = window.prompt(`Amount to refund in NGN. Remaining: ₦${(tx.refundable_remaining_kobo / 100).toLocaleString()}. Leave blank for full remaining balance:`);
                                if (rawAmount === null) return;
                                const amount = rawAmount.trim() ? Math.round(Number(rawAmount) * 100) : tx.refundable_remaining_kobo;
                                if (!Number.isSafeInteger(amount) || amount < 1 || amount > tx.refundable_remaining_kobo) {
                                  setAdminError('Enter a valid refund amount within the remaining refundable balance.');
                                  return;
                                }
                                setAdminActionId(tx.id);
                                setAdminError('');
                                try {
                                  const refundResponse = await fetch('/api/refunds', {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userToken}` },
                                    body: JSON.stringify({ order_id: tx.id, reason: reason.trim(), amount_kobo: amount }),
                                  });
                                  const refundData = await refundResponse.json().catch(() => null);
                                  if (!refundResponse.ok) throw new Error(refundData?.error || 'Refund request failed.');
                                  setGlobalNotice({ type: 'success', message: refundData?.status === 'REFUNDED' ? 'Refund processed successfully.' : 'Refund request submitted. Check its status before retrying.' });
                                  await fetchAdminTransactions();
                                } catch (err: any) {
                                  setAdminError(err?.message || 'Refund request failed.');
                                } finally {
                                  setAdminActionId(null);
                                }
                              }} disabled={adminActionId === tx.id} className="rounded-[var(--radius-md)] border border-[var(--line)] px-3 py-2 text-xs font-semibold text-[var(--text)] disabled:opacity-50">
                                {adminActionId === tx.id ? 'Processing…' : 'Issue refund'}
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}

        {/* IN-APP SANDBOX TEST PAYMENT */}
        {currentView === 'sandbox-payment' && sandboxPayment && (
          <SandboxPaymentView
            order={sandboxPayment.order}
            provider={sandboxPayment.provider}
            token={userToken}
            onRefreshToken={getIdToken}
            onAuthExpired={() => handleAuthExpired('Your session expired. Sign in again.')}
            onSuccess={(_paidOrder, count) => {
              setSandboxPayment(null);
              setSelectedQuantities({});
              fetchEvents();
              fetchMyTickets();
              fetchMyOrders();
              setMyTicketsTab('tickets');
              setGlobalNotice({
                type: 'success',
                message: `Payment confirmed. ${count} QR ${count === 1 ? 'pass is' : 'passes are'} ready in My tickets.`,
              });
              setCurrentView('my-tickets');
            }}
            onCancelled={(message) => {
              setSandboxPayment(null);
              fetchEvents();
              setGlobalNotice({ type: 'info', message });
              setCurrentView(activeEventDetail ? 'event-detail' : 'events');
            }}
          />
        )}

        {/* PAYMENT STATUS CALLBACK */}
        {currentView === 'payment-status' && (
          <div className="animate-view-enter mx-auto my-16 max-w-md px-4">
            <div className="space-y-6 rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)] p-8 text-center">
              {paymentStatusLoading ? (
                <div className="space-y-3 py-4">
                  <RefreshCw
                    className="mx-auto h-7 w-7 animate-spin text-[var(--accent)]"
                    aria-hidden="true"
                  />
                  <h1 className="font-display text-2xl font-bold text-[var(--text)]">
                    Verifying payment
                  </h1>
                  <p className="text-sm text-[var(--text-muted)]">
                    Checking order reference <span className="font-mono text-xs">{paymentStatusRef}</span>
                  </p>
                </div>
              ) : paymentStatusError ? (
                <div className="space-y-4">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--danger-soft)] text-[var(--danger)]">
                    <AlertCircle className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <div className="space-y-1.5">
                    <h1 className="font-display text-2xl font-bold text-[var(--text)]">
                      Verification incomplete
                    </h1>
                    <p className="text-sm leading-relaxed text-[var(--text-muted)]">
                      {paymentStatusError}
                    </p>
                  </div>
                  <div className="flex flex-col gap-2">
                    <button
                      type="button"
                      onClick={() => setAuthModalOpen(true)}
                      className="min-h-[44px] w-full rounded-[var(--radius-md)] bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]"
                    >
                      Sign in and check tickets
                    </button>
                    <button
                      type="button"
                      onClick={() => setCurrentView('events')}
                      className="min-h-[40px] w-full py-2 text-sm text-[var(--text-muted)] hover:text-[var(--text)]"
                    >
                      Back to events
                    </button>
                  </div>
                </div>
              ) : paymentStatusData?.status === 'PAID' ? (
                <>
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[var(--success-soft)] text-[var(--success)]">
                    <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
                  </div>

                  <div className="space-y-1.5">
                    <h1 className="font-display text-2xl font-bold text-[var(--text)]">
                      Payment confirmed
                    </h1>
                    <p className="text-sm text-[var(--text-muted)]">
                      Your passes are ready in My tickets and a receipt has been sent to your email.
                    </p>
                  </div>

                  {paymentStatusData?.order && (
                    <dl className="space-y-2 rounded-[var(--radius-md)] bg-[var(--bg)] p-4 text-left text-sm">
                      <div className="flex justify-between gap-3">
                        <dt className="text-[var(--text-muted)]">Reference</dt>
                        <dd className="font-mono text-xs text-[var(--text)]">
                          {paymentStatusData.order.payment_reference}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt className="text-[var(--text-muted)]">Passes issued</dt>
                        <dd className="font-mono font-semibold tabular-nums text-[var(--text)]">
                          {paymentStatusData.tickets?.length || 0}
                        </dd>
                      </div>
                    </dl>
                  )}

                  <button
                    type="button"
                    onClick={() => setCurrentView('my-tickets')}
                    className="min-h-[48px] w-full rounded-[var(--radius-md)] bg-[var(--accent)] px-4 py-3 text-sm font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)]"
                  >
                    View my tickets
                  </button>
                </>
              ) : (
                <div className="space-y-4">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--info-soft)] text-[var(--info)]">
                    <AlertCircle className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <div className="space-y-1.5">
                    <h1 className="font-display text-2xl font-bold text-[var(--text)]">
                      Order status: {formatOrderStatus(paymentStatusData?.status || 'PENDING')}
                    </h1>
                    <p className="text-sm leading-relaxed text-[var(--text-muted)]">
                      Payment has not settled yet. Check My tickets shortly or return to browse events.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCurrentView('my-tickets')}
                    className="min-h-[44px] w-full rounded-[var(--radius-md)] bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]"
                  >
                    Go to my tickets
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      <footer className="mt-16 border-t border-[var(--line)] bg-[var(--surface)]">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-6 text-sm text-[var(--text-muted)] sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <span className="font-display font-bold text-[var(--text)]">TicketWave</span>
          <span>Digital box office for live events and local gatherings.</span>
        </div>
      </footer>

      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={(u, t) => handleAuthSuccess(u, t)}
      />

      {activeEventDetail && (
        <CheckoutModal
          isOpen={checkoutModalOpen}
          onClose={() => setCheckoutModalOpen(false)}
          event={activeEventDetail}
          selectedTickets={selectedCheckoutItems}
          user={user}
          token={userToken}
          onRefreshToken={getIdToken}
          onRequireAuth={() => {
            setCheckoutModalOpen(false);
            setAuthModalOpen(true);
          }}
          onOpenSandboxPayment={(order, prov) => {
            setSandboxPayment({ order, provider: prov });
            setCurrentView('sandbox-payment');
          }}
          onOrderComplete={() => {
            setSelectedQuantities({});
            fetchEvents();
            fetchMyTickets();
            fetchMyOrders();
            setMyTicketsTab('tickets');
            setCurrentView('my-tickets');
          }}
        />
      )}

      <OrganizerCreateEventModal
        isOpen={createEventModalOpen}
        onClose={() => {
          setCreateEventModalOpen(false);
          setEditingEvent(null);
        }}
        token={userToken}
        editingEvent={editingEvent}
        onAuthExpired={() => handleAuthExpired('Your session expired. Sign in again.')}
        onSuccess={() => {
          fetchEvents();
          if (currentView === 'organizer-dashboard') fetchOrganizerData();
        }}
      />

      {ticketTierEvent && (
        <OrganizerTicketTierManager
          eventId={ticketTierEvent.id}
          eventTitle={ticketTierEvent.title}
          ticketTypes={ticketTierEvent.ticket_types || []}
          token={userToken}
          onClose={() => setTicketTierEvent(null)}
          onSaved={() => fetchOrganizerData()}
        />
      )}

      <AttendeeRosterModal
        isOpen={Boolean(rosterEvent)}
        onClose={() => setRosterEvent(null)}
        eventId={rosterEvent?.id || null}
        eventTitle={rosterEvent?.title || ''}
        token={userToken}
        onAuthExpired={() => handleAuthExpired('Your session expired. Sign in again.')}
      />

      <RefundModal
        isOpen={refundModalOpen}
        onClose={() => setRefundModalOpen(false)}
        order={orderToRefund}
        token={userToken}
        onAuthExpired={() => handleAuthExpired('Your session expired. Sign in again.')}
        onSuccess={() => {
          if (currentView === 'organizer-dashboard') fetchOrganizerData();
        }}
      />
    </div>
  );
}
