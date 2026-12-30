import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Event, Order, TicketType } from '../types';

interface SelectedTicket {
  ticketType: TicketType;
  quantity: number;
}

interface CheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  event: Event;
  selectedTickets: SelectedTicket[];
  user: any;
  token?: string | null;
  onRefreshToken?: () => Promise<string | null>;
  onRequireAuth?: () => void;
  onOrderComplete?: (order: Order) => void;
}

type CheckoutStep = 'details' | 'reserved' | 'expired' | 'confirmed';
type PaymentProviderId = 'paystack' | 'bachs';

interface ProviderOption {
  id: PaymentProviderId;
  label: string;
  description: string;
  logo_url: string;
  configured: boolean;
  available: boolean;
}

const DEFAULT_PROVIDERS: ProviderOption[] = [
  {
    id: 'paystack',
    label: 'Paystack',
    description: 'Cards, bank transfer and USSD',
    logo_url: '/images/paystack-logo.png',
    configured: false,
    available: false,
  },
  {
    id: 'bachs',
    label: 'Bachs.io',
    description: 'Hosted checkout and transfers',
    logo_url: '/images/bachs-logo.svg',
    configured: false,
    available: false,
  },
];

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `idem_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function isSafeHttpUrl(rawUrl: unknown): rawUrl is string {
  if (typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl, window.location.origin);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function formatCountdown(secondsLeft: number): string {
  const safe = Math.max(0, Math.floor(secondsLeft));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

const ProviderLogo: React.FC<{ provider: ProviderOption }> = ({ provider }) => {
  if (provider.id === 'paystack') {
    return (
      <img
        src="/images/paystack-logo.png"
        alt="Paystack"
        className="h-5 w-auto max-w-[132px] object-contain object-left"
      />
    );
  }
  return (
    <span className="inline-flex items-center gap-2">
      <img
        src="/images/bachs-logo.svg"
        alt=""
        className="h-6 w-6 shrink-0 rounded-[4px]"
      />
      <span className="font-display text-base font-bold leading-none text-[var(--text)]">
        Bachs.io
      </span>
    </span>
  );
};

export const CheckoutModal: React.FC<CheckoutModalProps> = ({
  isOpen,
  onClose,
  event,
  selectedTickets,
  user,
  token,
  onRefreshToken,
  onRequireAuth,
  onOrderComplete,
}) => {
  const [step, setStep] = useState<CheckoutStep>('details');
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [providerOptions, setProviderOptions] = useState<ProviderOption[]>(DEFAULT_PROVIDERS);
  const [provider, setProvider] = useState<PaymentProviderId>('paystack');
  const [providersLoaded, setProvidersLoaded] = useState(false);

  const [busyAction, setBusyAction] = useState<'reserving' | 'initializing' | 'cancelling' | null>(null);
  const [error, setError] = useState('');

  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => createIdempotencyKey());
  const [reservedOrder, setReservedOrder] = useState<Order | null>(null);
  const [reservedSelectionSig, setReservedSelectionSig] = useState<string>('');
  const [authorizationUrl, setAuthorizationUrl] = useState<string | null>(null);
  const [confirmedTicketCount, setConfirmedTicketCount] = useState<number>(0);
  const [secondsRemaining, setSecondsRemaining] = useState<number>(0);

  const selectionSignature = selectedTickets
    .map((s) => `${s.ticketType.id}:${s.quantity}`)
    .sort()
    .join('|');

  const mountedRef = useRef(true);
  const attemptSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setCustomerName((prev) => prev || user?.name || '');
    setCustomerEmail((prev) => prev || user?.email || '');
    setCustomerPhone((prev) => prev || user?.phone || '');
  }, [isOpen, user?.name, user?.email, user?.phone]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/payments/providers');
        const data = await res.json().catch(() => null);
        if (cancelled || !res.ok || !Array.isArray(data?.providers)) return;
        setProviderOptions(data.providers);
        if (data.default_provider === 'paystack' || data.default_provider === 'bachs') {
          setProvider(data.default_provider);
        }
      } catch {
        // Keep safe defaults
      } finally {
        if (!cancelled) setProvidersLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) {
      attemptSeqRef.current += 1;
      setBusyAction(null);
      setError('');
      return;
    }
    if (
      !reservedOrder ||
      reservedOrder.event_id !== event.id ||
      (reservedSelectionSig && reservedSelectionSig !== selectionSignature)
    ) {
      setStep('details');
      setReservedOrder(null);
      setReservedSelectionSig('');
      setAuthorizationUrl(null);
      setConfirmedTicketCount(0);
      setIdempotencyKey(createIdempotencyKey());
      setError('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, event.id, selectionSignature]);

  useEffect(() => {
    if (!isOpen || step !== 'reserved' || !reservedOrder?.expires_at) return;

    const tick = () => {
      const diffMs = Date.parse(reservedOrder.expires_at) - Date.now();
      const secs = Math.max(0, Math.floor(diffMs / 1000));
      setSecondsRemaining(secs);
      if (secs <= 0) {
        setAuthorizationUrl(null);
        setStep('expired');
        setError('Your 15-minute reservation expired and tickets were released. Start a new reservation.');
      }
    };

    tick();
    const interval = window.setInterval(tick, 1000);
    return () => window.clearInterval(interval);
  }, [isOpen, step, reservedOrder?.expires_at]);

  const handleClose = useCallback(() => {
    if (busyAction !== null) return;
    onClose();
  }, [busyAction, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, handleClose]);

  if (!isOpen) return null;

  const authToken = token || null;
  const isAuthenticated = Boolean(user && authToken);
  const isBusy = busyAction !== null;

  const previewSubtotalKobo = selectedTickets.reduce(
    (sum, item) => sum + item.ticketType.price_kobo * item.quantity,
    0,
  );
  const previewPlatformFeeKobo = Math.round(previewSubtotalKobo * 0.05);
  const previewProcessingFeeKobo = previewSubtotalKobo > 0 ? 30000 : 0;
  const previewTotalKobo = previewSubtotalKobo + previewPlatformFeeKobo + previewProcessingFeeKobo;

  const displaySubtotalKobo = reservedOrder ? reservedOrder.subtotal_kobo : previewSubtotalKobo;
  const displayPlatformFeeKobo = reservedOrder ? reservedOrder.platform_fee_kobo : previewPlatformFeeKobo;
  const displayProcessingFeeKobo = reservedOrder ? reservedOrder.processing_fee_kobo : previewProcessingFeeKobo;
  const displayTotalKobo = reservedOrder ? reservedOrder.total_kobo : previewTotalKobo;
  const isFreeOrder = displayTotalKobo === 0;
  const anyProviderConfigured = providerOptions.some((p) => p.configured);
  const selectedProviderMeta = providerOptions.find((p) => p.id === provider) || providerOptions[0];
  const selectedProviderLabel = selectedProviderMeta?.label || 'Paystack';

  const buildAuthHeaders = async () => {
    const freshToken = (onRefreshToken ? await onRefreshToken() : null) || authToken;
    return {
      'Content-Type': 'application/json',
      ...(freshToken ? { Authorization: `Bearer ${freshToken}` } : {}),
    };
  };

  const handleStartNewReservation = () => {
    attemptSeqRef.current += 1;
    setReservedOrder(null);
    setReservedSelectionSig('');
    setAuthorizationUrl(null);
    setConfirmedTicketCount(0);
    setSecondsRemaining(0);
    setIdempotencyKey(createIdempotencyKey());
    setError('');
    setStep('details');
  };

  const initializePaymentForOrder = async (
    order: Order,
    selectedProvider: PaymentProviderId,
    attemptId: number,
  ) => {
    setBusyAction('initializing');
    setError('');

    try {
      const headers = await buildAuthHeaders();
      const payRes = await fetch('/api/payments/initialize', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          order_id: order.id,
          provider_name: selectedProvider,
          callback_url: `${window.location.origin}/?ref=${encodeURIComponent(order.payment_reference)}`,
        }),
      });

      const payData = await payRes.json().catch(() => ({}));
      if (!mountedRef.current || attemptSeqRef.current !== attemptId) return;

      if (payRes.status === 401) {
        setAuthorizationUrl(null);
        setError('Your session expired. Sign in again to continue payment.');
        return;
      }

      if (payRes.status === 409) {
        setAuthorizationUrl(null);
        setStep('expired');
        setError(payData.error || 'This reservation is no longer active. Start a new one.');
        return;
      }

      if (!payRes.ok) {
        setAuthorizationUrl(null);
        setStep('reserved');
        setError(
          payData.error ||
            'Your tickets are reserved, but payment could not be initialized. Retry or choose the other provider.',
        );
        return;
      }

      if (!isSafeHttpUrl(payData.authorization_url)) {
        setAuthorizationUrl(null);
        setStep('reserved');
        setError('Payment provider returned an invalid checkout URL. Try again or switch provider.');
        return;
      }

      setAuthorizationUrl(payData.authorization_url);
      setStep('reserved');
      // Redirect straight to the live provider hosted checkout
      window.location.assign(payData.authorization_url);
    } catch (err: any) {
      if (!mountedRef.current || attemptSeqRef.current !== attemptId) return;
      setAuthorizationUrl(null);
      setStep('reserved');
      setError(
        err?.message ||
          'Network error while contacting payment provider. Your tickets remain reserved until the timer expires.',
      );
    } finally {
      if (mountedRef.current && attemptSeqRef.current === attemptId) {
        setBusyAction(null);
      }
    }
  };

  const handleReserveAndContinue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;

    if (!isAuthenticated) {
      setError('Sign in to reserve tickets and complete your order.');
      return;
    }

    if (selectedTickets.length === 0) {
      setError('Select at least one ticket before continuing.');
      return;
    }

    if (!isFreeOrder && !selectedProviderMeta?.configured) {
      setError(
        `${selectedProviderLabel} API key is not configured on the server yet. Add ${
          provider === 'bachs' ? 'BACHS_SECRET_KEY' : 'PAYSTACK_SECRET_KEY'
        } in environment variables to enable live checkout.`,
      );
      return;
    }

    const trimmedName = customerName.trim();
    const trimmedEmail = customerEmail.trim();
    if (trimmedName.length < 2) {
      setError('Enter your full name (at least 2 characters).');
      return;
    }
    if (!EMAIL_REGEX.test(trimmedEmail)) {
      setError('Enter a valid email address so we can deliver your tickets.');
      return;
    }

    const attemptId = ++attemptSeqRef.current;
    setError('');
    setBusyAction('reserving');

    try {
      let order = reservedOrder;
      if (!order) {
        const headers = await buildAuthHeaders();
        const checkoutRes = await fetch('/api/checkout', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            event_id: event.id,
            customer_name: trimmedName,
            customer_email: trimmedEmail,
            customer_phone: customerPhone.trim(),
            idempotency_key: idempotencyKey,
            items: selectedTickets.map((s) => ({
              ticket_type_id: s.ticketType.id,
              quantity: s.quantity,
            })),
          }),
        });

        const checkoutData = await checkoutRes.json().catch(() => ({}));
        if (!mountedRef.current || attemptSeqRef.current !== attemptId) return;

        if (checkoutRes.status === 401) {
          setError('Your session expired. Sign in again to complete checkout.');
          setBusyAction(null);
          return;
        }

        if (checkoutRes.status === 409) {
          setIdempotencyKey(createIdempotencyKey());
          setError(checkoutData.error || 'Your previous reservation expired. Submit again to reserve tickets.');
          setBusyAction(null);
          return;
        }

        if (!checkoutRes.ok || !checkoutData.order) {
          throw new Error(checkoutData.error || 'Unable to reserve tickets. Try again.');
        }

        order = checkoutData.order as Order;
        setReservedOrder(order);
        setReservedSelectionSig(selectionSignature);
        const diffSecs = Math.max(0, Math.floor((Date.parse(order.expires_at) - Date.now()) / 1000));
        setSecondsRemaining(diffSecs);

        if (order.status === 'PAID') {
          setConfirmedTicketCount(order.tickets?.length || selectedTickets.reduce((s, i) => s + i.quantity, 0));
          setStep('confirmed');
          setBusyAction(null);
          return;
        }
      }

      if (order.total_kobo === 0) {
        const headers = await buildAuthHeaders();
        const freeRes = await fetch(`/api/checkout/orders/${encodeURIComponent(order.id)}/confirm-free`, {
          method: 'POST',
          headers,
        });
        const freeData = await freeRes.json().catch(() => ({}));
        if (!mountedRef.current || attemptSeqRef.current !== attemptId) return;

        if (!freeRes.ok) {
          if (freeRes.status === 409) {
            setStep('expired');
          } else {
            setStep('reserved');
          }
          setError(freeData.error || 'Could not confirm your free registration. Retry.');
          setBusyAction(null);
          return;
        }

        setConfirmedTicketCount(
          Array.isArray(freeData.tickets)
            ? freeData.tickets.length
            : selectedTickets.reduce((s, i) => s + i.quantity, 0),
        );
        setStep('confirmed');
        setBusyAction(null);
        return;
      }

      await initializePaymentForOrder(order, provider, attemptId);
    } catch (err: any) {
      if (!mountedRef.current || attemptSeqRef.current !== attemptId) return;
      setError(err?.message || 'An unexpected error occurred during checkout.');
      setBusyAction(null);
    }
  };

  const handleRetryPaymentInit = async () => {
    if (!reservedOrder || isBusy) return;
    if (Date.parse(reservedOrder.expires_at) <= Date.now()) {
      setStep('expired');
      setError('Your reservation expired. Start a new reservation.');
      return;
    }
    const attemptId = ++attemptSeqRef.current;
    await initializePaymentForOrder(reservedOrder, provider, attemptId);
  };

  const handleCancelReservation = async () => {
    if (!reservedOrder || isBusy) return;
    const attemptId = ++attemptSeqRef.current;
    setBusyAction('cancelling');
    setError('');

    try {
      const headers = await buildAuthHeaders();
      const res = await fetch(`/api/checkout/orders/${encodeURIComponent(reservedOrder.id)}/cancel`, {
        method: 'POST',
        headers,
      });
      const data = await res.json().catch(() => ({}));
      if (!mountedRef.current || attemptSeqRef.current !== attemptId) return;

      if (!res.ok) {
        throw new Error(data.error || 'Could not cancel reservation.');
      }

      handleStartNewReservation();
    } catch (err: any) {
      if (!mountedRef.current || attemptSeqRef.current !== attemptId) return;
      setError(err?.message || 'Unable to release your reservation right now.');
    } finally {
      if (mountedRef.current && attemptSeqRef.current === attemptId) {
        setBusyAction(null);
      }
    }
  };

  const handleRedirectToGateway = () => {
    if (!authorizationUrl || !isSafeHttpUrl(authorizationUrl)) {
      setError('Payment checkout URL is invalid. Retry payment initialization.');
      return;
    }
    window.location.assign(authorizationUrl);
  };

  const isExpiringSoon = secondsRemaining > 0 && secondsRemaining <= 120;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[#0C1421]/60 p-4"
      onClick={handleClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="checkout-modal-title"
    >
      <div
        className="relative my-8 w-full max-w-xl space-y-6 rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-8"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={handleClose}
          disabled={isBusy}
          aria-label="Close checkout"
          className="absolute right-4 top-4 flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-md)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg)] hover:text-[var(--text)] disabled:opacity-30"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>

        {/* Header */}
        <div className="space-y-2 pr-10">
          <h2 id="checkout-modal-title" className="font-display text-2xl font-bold text-[var(--text)]">
            {step === 'details' && 'Complete your order'}
            {step === 'reserved' && 'Tickets reserved'}
            {step === 'expired' && 'Reservation expired'}
            {step === 'confirmed' && 'Registration confirmed'}
          </h2>
          <p className="text-sm text-[var(--text-muted)]">
            {event.title} at {event.venue}, {event.city}
          </p>

          {(step === 'details' || step === 'reserved') && (
            <ol className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs font-medium">
              <li className={step === 'details' ? 'font-semibold text-[var(--accent)]' : 'text-[var(--text-muted)]'}>
                1. Details and hold
              </li>
              <li className={step === 'reserved' ? 'font-semibold text-[var(--accent)]' : 'text-[var(--text-muted)]'}>
                2. Payment
              </li>
              <li className="text-[var(--text-muted)]">3. Passes</li>
            </ol>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-[var(--radius-md)] bg-[var(--danger-soft)] p-3.5 text-sm font-medium leading-relaxed text-[var(--danger)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {/* Order Summary Ledger */}
        {step !== 'confirmed' && (
          <div className="space-y-3 rounded-[var(--radius-md)] bg-[var(--bg)] p-4">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-[var(--text)]">Order summary</h3>
              {reservedOrder && (
                <span className="font-mono text-xs text-[var(--text-muted)]">
                  {reservedOrder.payment_reference}
                </span>
              )}
            </div>

            <div className="divide-y divide-[var(--line)]">
              {selectedTickets.map(({ ticketType, quantity }) => (
                <div key={ticketType.id} className="flex justify-between py-2 text-sm first:pt-0">
                  <div>
                    <span className="font-semibold text-[var(--text)]">{ticketType.name}</span>
                    <span className="ml-2 text-xs text-[var(--text-muted)]">× {quantity}</span>
                  </div>
                  <span className="font-mono tabular-nums text-[var(--text)]">
                    {ticketType.price_kobo === 0
                      ? 'Free'
                      : `₦${((ticketType.price_kobo * quantity) / 100).toLocaleString()}`}
                  </span>
                </div>
              ))}
            </div>

            <div className="space-y-1.5 border-t border-[var(--line)] pt-3 text-sm text-[var(--text-muted)]">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums text-[var(--text)]">
                  {displaySubtotalKobo === 0 ? 'Free' : `₦${(displaySubtotalKobo / 100).toLocaleString()}`}
                </span>
              </div>
              {displaySubtotalKobo > 0 && (
                <>
                  <div className="flex justify-between">
                    <span>Platform fee (5%)</span>
                    <span className="font-mono tabular-nums text-[var(--text)]">
                      ₦{(displayPlatformFeeKobo / 100).toLocaleString()}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Processing fee</span>
                    <span className="font-mono tabular-nums text-[var(--text)]">
                      ₦{(displayProcessingFeeKobo / 100).toLocaleString()}
                    </span>
                  </div>
                </>
              )}
              <div className="flex justify-between border-t border-[var(--line)] pt-2 text-base font-bold text-[var(--text)]">
                <span>Total</span>
                <span className="font-mono tabular-nums text-[var(--accent)]">
                  {isFreeOrder ? 'Free' : `₦${(displayTotalKobo / 100).toLocaleString()}`}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Details & Live Payment Provider Picker */}
        {step === 'details' && (
          <>
            {!isAuthenticated ? (
              <div className="space-y-4 rounded-[var(--radius-md)] bg-[var(--bg)] p-5 text-center">
                <p className="text-sm text-[var(--text)]">
                  Sign in to hold tickets and link this order to your account.
                </p>
                {onRequireAuth && (
                  <button
                    type="button"
                    onClick={onRequireAuth}
                    className="min-h-[44px] rounded-[var(--radius-md)] bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)]"
                  >
                    Sign in to continue
                  </button>
                )}
              </div>
            ) : (
              <form onSubmit={handleReserveAndContinue} className="space-y-5">
                <div className="space-y-3">
                  <h3 className="text-sm font-semibold text-[var(--text)]">Ticket holder details</h3>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="chk-name" className="mb-1 block text-xs font-medium text-[var(--text)]">
                        Full name
                      </label>
                      <input
                        id="chk-name"
                        type="text"
                        required
                        disabled={isBusy}
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="Chidi Okonkwo"
                        className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--line-strong)] bg-[var(--surface)] px-3.5 py-2 text-sm text-[var(--text)] disabled:bg-[var(--bg)]"
                      />
                    </div>
                    <div>
                      <label htmlFor="chk-email" className="mb-1 block text-xs font-medium text-[var(--text)]">
                        Email address
                      </label>
                      <input
                        id="chk-email"
                        type="email"
                        required
                        disabled={isBusy}
                        value={customerEmail}
                        onChange={(e) => setCustomerEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--line-strong)] bg-[var(--surface)] px-3.5 py-2 text-sm text-[var(--text)] disabled:bg-[var(--bg)]"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="chk-phone" className="mb-1 block text-xs font-medium text-[var(--text)]">
                      Phone number (optional)
                    </label>
                    <input
                      id="chk-phone"
                      type="tel"
                      disabled={isBusy}
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="+234 801 234 5678"
                      className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--line-strong)] bg-[var(--surface)] px-3.5 py-2 text-sm text-[var(--text)] disabled:bg-[var(--bg)]"
                    />
                  </div>
                </div>

                {!isFreeOrder && (
                  <fieldset className="space-y-2.5">
                    <legend className="text-sm font-semibold text-[var(--text)]">
                      Payment provider
                    </legend>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {providerOptions.map((gw) => {
                        const selected = provider === gw.id;
                        return (
                          <button
                            key={gw.id}
                            type="button"
                            aria-pressed={selected}
                            disabled={isBusy}
                            onClick={() => {
                              setProvider(gw.id);
                              setError('');
                            }}
                            className={`flex min-h-[78px] flex-col justify-between gap-2 rounded-[var(--radius-md)] border p-3.5 text-left transition-colors duration-150 disabled:opacity-50 ${
                              selected
                                ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                                : 'border-[var(--line)] bg-[var(--surface)] hover:border-[var(--line-strong)]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <ProviderLogo provider={gw} />
                              {selected && (
                                <ShieldCheck
                                  className="h-4 w-4 shrink-0 text-[var(--accent)]"
                                  aria-hidden="true"
                                />
                              )}
                            </div>
                            <span className="text-xs text-[var(--text-muted)]">
                              {gw.configured ? gw.description : 'API key not set on server'}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {providersLoaded && !anyProviderConfigured && (
                      <p className="rounded-[var(--radius-md)] bg-[var(--info-soft)] p-3 text-xs leading-relaxed text-[var(--info)]">
                        Set <code className="font-mono font-semibold">PAYSTACK_SECRET_KEY</code> or{' '}
                        <code className="font-mono font-semibold">BACHS_SECRET_KEY</code> on the
                        server to enable live payments.
                      </p>
                    )}
                  </fieldset>
                )}

                <button
                  type="submit"
                  disabled={
                    isBusy ||
                    selectedTickets.length === 0 ||
                    (!isFreeOrder && providersLoaded && !selectedProviderMeta?.configured)
                  }
                  className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--accent)] px-4 py-3 text-sm font-semibold text-[var(--accent-ink)] transition-colors duration-150 hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  {busyAction === 'reserving' ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>Reserving tickets...</span>
                    </>
                  ) : busyAction === 'initializing' ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>Connecting to {selectedProviderLabel}...</span>
                    </>
                  ) : isFreeOrder ? (
                    <span>Complete free registration</span>
                  ) : (
                    <>
                      <Lock className="h-4 w-4" aria-hidden="true" />
                      <span>
                        Pay ₦{(displayTotalKobo / 100).toLocaleString()} with {selectedProviderLabel}
                      </span>
                    </>
                  )}
                </button>
              </form>
            )}
          </>
        )}

        {/* Active reservation hold */}
        {step === 'reserved' && reservedOrder && (
          <div className="space-y-4">
            <div
              className={`flex items-center justify-between gap-4 rounded-[var(--radius-md)] p-4 ${
                isExpiringSoon
                  ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                  : 'bg-[var(--accent-soft)] text-[var(--accent)]'
              }`}
            >
              <div className="flex items-center gap-2.5 text-sm">
                <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Tickets held. Finish payment before the timer runs out.</span>
              </div>
              <span className="shrink-0 font-mono text-sm font-bold tabular-nums">
                {formatCountdown(secondsRemaining)}
              </span>
            </div>

            {!authorizationUrl && (
              <fieldset className="space-y-2">
                <legend className="text-sm font-semibold text-[var(--text)]">
                  Payment provider
                </legend>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {providerOptions.map((gw) => (
                    <button
                      key={gw.id}
                      type="button"
                      aria-pressed={provider === gw.id}
                      disabled={isBusy}
                      onClick={() => setProvider(gw.id)}
                      className={`flex min-h-[52px] items-center justify-between gap-2 rounded-[var(--radius-md)] border px-3.5 py-2 text-left transition-colors disabled:opacity-45 ${
                        provider === gw.id
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                          : 'border-[var(--line)] bg-[var(--surface)] hover:border-[var(--line-strong)]'
                      }`}
                    >
                      <ProviderLogo provider={gw} />
                      {provider === gw.id && (
                        <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                      )}
                    </button>
                  ))}
                </div>
              </fieldset>
            )}

            <div className="space-y-2.5">
              {authorizationUrl ? (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleRedirectToGateway}
                  className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--accent)] px-4 py-3 text-sm font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  <Lock className="h-4 w-4" aria-hidden="true" />
                  <span>
                    Continue to {selectedProviderLabel} (₦{(displayTotalKobo / 100).toLocaleString()})
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isBusy || !selectedProviderMeta?.configured}
                  onClick={handleRetryPaymentInit}
                  className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--accent)] px-4 py-3 text-sm font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  {busyAction === 'initializing' ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>Connecting to {selectedProviderLabel}...</span>
                    </>
                  ) : (
                    <>
                      <RefreshCw className="h-4 w-4" aria-hidden="true" />
                      <span>Retry with {selectedProviderLabel}</span>
                    </>
                  )}
                </button>
              )}

              <button
                type="button"
                disabled={isBusy}
                onClick={handleCancelReservation}
                className="min-h-[44px] w-full rounded-[var(--radius-md)] px-4 py-2.5 text-sm font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] disabled:opacity-40"
              >
                {busyAction === 'cancelling'
                  ? 'Releasing reserved tickets...'
                  : 'Cancel reservation and release tickets'}
              </button>
            </div>
          </div>
        )}

        {/* Expired state */}
        {step === 'expired' && (
          <div className="space-y-3">
            <button
              type="button"
              onClick={handleStartNewReservation}
              className="min-h-[48px] w-full rounded-[var(--radius-md)] bg-[var(--accent)] px-4 py-3 text-sm font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)]"
            >
              Start new reservation
            </button>
            <button
              type="button"
              onClick={handleClose}
              className="min-h-[44px] w-full rounded-[var(--radius-md)] px-4 py-2.5 text-sm font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--bg)] hover:text-[var(--text)]"
            >
              Back to event
            </button>
          </div>
        )}

        {/* Confirmed free order */}
        {step === 'confirmed' && (
          <div className="space-y-5 py-2 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[var(--success-soft)] text-[var(--success)]">
              <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="text-base text-[var(--text)]">
                {confirmedTicketCount} {confirmedTicketCount === 1 ? 'ticket is' : 'tickets are'} ready in My tickets.
              </p>
              {reservedOrder && (
                <p className="font-mono text-xs text-[var(--text-muted)]">
                  Reference: {reservedOrder.payment_reference}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                const completedOrder = reservedOrder;
                handleStartNewReservation();
                onClose();
                if (completedOrder && onOrderComplete) {
                  onOrderComplete(completedOrder);
                }
              }}
              className="min-h-[48px] w-full rounded-[var(--radius-md)] bg-[var(--accent)] px-4 py-3 text-sm font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)]"
            >
              View my tickets
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
