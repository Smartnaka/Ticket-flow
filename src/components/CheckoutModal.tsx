import {
  AlertCircle,
  CheckCircle2,
  Clock,
  CreditCard,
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
  onRequireAuth?: () => void;
  onOrderComplete?: (order: Order) => void;
}

type CheckoutStep = 'details' | 'reserved' | 'expired' | 'confirmed';
type PaymentProviderId = 'paystack' | 'flutterwave' | 'bachs';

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

export const CheckoutModal: React.FC<CheckoutModalProps> = ({
  isOpen,
  onClose,
  event,
  selectedTickets,
  user,
  token,
  onRequireAuth,
  onOrderComplete,
}) => {
  const [step, setStep] = useState<CheckoutStep>('details');
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [provider, setProvider] = useState<PaymentProviderId>('bachs');

  const [busyAction, setBusyAction] = useState<'reserving' | 'initializing' | 'cancelling' | null>(null);
  const [error, setError] = useState('');

  // Persisted reservation state for idempotent retry & cancellation
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => createIdempotencyKey());
  const [reservedOrder, setReservedOrder] = useState<Order | null>(null);
  const [authorizationUrl, setAuthorizationUrl] = useState<string | null>(null);
  const [confirmedTicketCount, setConfirmedTicketCount] = useState<number>(0);
  const [secondsRemaining, setSecondsRemaining] = useState<number>(0);

  const mountedRef = useRef(true);
  const attemptSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Sync user profile fields whenever the modal opens or auth user changes
  useEffect(() => {
    if (!isOpen) return;
    setCustomerName((prev) => prev || user?.name || '');
    setCustomerEmail((prev) => prev || user?.email || '');
    setCustomerPhone((prev) => prev || user?.phone || '');
  }, [isOpen, user?.name, user?.email, user?.phone]);

  // Reset modal state when opened fresh for a new checkout
  useEffect(() => {
    if (!isOpen) {
      attemptSeqRef.current += 1;
      setBusyAction(null);
      setError('');
      return;
    }
    if (!reservedOrder || reservedOrder.event_id !== event.id) {
      setStep('details');
      setReservedOrder(null);
      setAuthorizationUrl(null);
      setConfirmedTicketCount(0);
      setIdempotencyKey(createIdempotencyKey());
      setError('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, event.id]);

  // Live reservation expiration countdown driven by server expires_at
  useEffect(() => {
    if (!isOpen || step !== 'reserved' || !reservedOrder?.expires_at) return;

    const tick = () => {
      const diffMs = Date.parse(reservedOrder.expires_at) - Date.now();
      const secs = Math.max(0, Math.floor(diffMs / 1000));
      setSecondsRemaining(secs);
      if (secs <= 0) {
        setAuthorizationUrl(null);
        setStep('expired');
        setError('Your 15-minute reservation expired and tickets were released. Please start a new reservation.');
      }
    };

    tick();
    const interval = window.setInterval(tick, 1000);
    return () => window.clearInterval(interval);
  }, [isOpen, step, reservedOrder?.expires_at]);

  const handleClose = useCallback(() => {
    if (busyAction !== null) return; // Prevent interrupting in-flight transaction requests
    onClose();
  }, [busyAction, onClose]);

  // Allow Escape to close only when no request is in flight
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

  // Authoritative preview calculation (backend always recomputes on reservation)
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

  const buildAuthHeaders = () => ({
    'Content-Type': 'application/json',
    ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
  });

  const handleStartNewReservation = () => {
    attemptSeqRef.current += 1;
    setReservedOrder(null);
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
      const payRes = await fetch('/api/payments/initialize', {
        method: 'POST',
        headers: buildAuthHeaders(),
        body: JSON.stringify({
          order_id: order.id,
          provider_name: selectedProvider,
          callback_url: `${window.location.origin}/?ref=${encodeURIComponent(order.payment_reference)}`,
        }),
      });

      const payData = await payRes.json().catch(() => ({}));
      if (!mountedRef.current || attemptSeqRef.current !== attemptId) return;

      if (payRes.status === 409) {
        setAuthorizationUrl(null);
        setStep('expired');
        setError(payData.error || 'This reservation is no longer active. Please start a new one.');
        return;
      }

      if (!payRes.ok) {
        setAuthorizationUrl(null);
        setStep('reserved');
        setError(
          payData.error ||
            'Your tickets are reserved, but payment could not be initialized. Please retry or choose another gateway.',
        );
        return;
      }

      if (!isSafeHttpUrl(payData.authorization_url)) {
        setAuthorizationUrl(null);
        setStep('reserved');
        setError('Payment gateway returned an invalid checkout URL. Please try another gateway.');
        return;
      }

      setAuthorizationUrl(payData.authorization_url);
      setStep('reserved');
    } catch (err: any) {
      if (!mountedRef.current || attemptSeqRef.current !== attemptId) return;
      setAuthorizationUrl(null);
      setStep('reserved');
      setError(
        err?.message ||
          'Network error while contacting payment gateway. Your tickets remain reserved until the timer expires.',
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
      setError('Please sign in to reserve tickets and complete your order.');
      return;
    }

    if (selectedTickets.length === 0) {
      setError('Please select at least one ticket before continuing.');
      return;
    }

    const trimmedName = customerName.trim();
    const trimmedEmail = customerEmail.trim();
    if (trimmedName.length < 2) {
      setError('Please enter your full name (at least 2 characters).');
      return;
    }
    if (!EMAIL_REGEX.test(trimmedEmail)) {
      setError('Please enter a valid email address so we can deliver your tickets.');
      return;
    }

    const attemptId = ++attemptSeqRef.current;
    setError('');
    setBusyAction('reserving');

    try {
      // Reuse already-reserved order if Step 1 succeeded on an earlier try
      let order = reservedOrder;
      if (!order) {
        const checkoutRes = await fetch('/api/checkout', {
          method: 'POST',
          headers: buildAuthHeaders(),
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
          setError('Your session expired. Please sign in again to complete checkout.');
          setBusyAction(null);
          return;
        }

        if (checkoutRes.status === 409) {
          // Idempotent key pointed to an expired or cancelled order — rotate key cleanly
          setIdempotencyKey(createIdempotencyKey());
          setError(checkoutData.error || 'Your previous reservation expired. Please submit again to reserve tickets.');
          setBusyAction(null);
          return;
        }

        if (!checkoutRes.ok || !checkoutData.order) {
          throw new Error(checkoutData.error || 'Unable to reserve tickets. Please try again.');
        }

        order = checkoutData.order as Order;
        setReservedOrder(order);
        const diffSecs = Math.max(0, Math.floor((Date.parse(order.expires_at) - Date.now()) / 1000));
        setSecondsRemaining(diffSecs);

        // Order may already be PAID if replayed via idempotency
        if (order.status === 'PAID') {
          setConfirmedTicketCount(order.tickets?.length || selectedTickets.reduce((s, i) => s + i.quantity, 0));
          setStep('confirmed');
          setBusyAction(null);
          return;
        }
      }

      // Free (₦0) order path — confirm directly without payment gateway redirect
      if (order.total_kobo === 0) {
        const freeRes = await fetch(`/api/checkout/orders/${encodeURIComponent(order.id)}/confirm-free`, {
          method: 'POST',
          headers: buildAuthHeaders(),
        });
        const freeData = await freeRes.json().catch(() => ({}));
        if (!mountedRef.current || attemptSeqRef.current !== attemptId) return;

        if (!freeRes.ok) {
          if (freeRes.status === 409) {
            setStep('expired');
          } else {
            setStep('reserved');
          }
          setError(freeData.error || 'Could not confirm your free registration. Please retry.');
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

      // Paid order path — initialize payment gateway while holding reservation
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
      setError('Your reservation expired. Please start a new reservation.');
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
      const res = await fetch(`/api/checkout/orders/${encodeURIComponent(reservedOrder.id)}/cancel`, {
        method: 'POST',
        headers: buildAuthHeaders(),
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
      setError('Payment checkout URL is invalid. Please retry payment initialization.');
      return;
    }
    window.location.assign(authorizationUrl);
  };

  const isExpiringSoon = secondsRemaining > 0 && secondsRemaining <= 120;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 backdrop-blur-[1px] p-4 overflow-y-auto"
      onClick={handleClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="checkout-modal-title"
    >
      <div
        className="bg-white border border-zinc-200 rounded-xl w-full max-w-xl p-6 sm:p-8 shadow-xl space-y-6 relative my-8"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={handleClose}
          disabled={isBusy}
          aria-label="Close checkout"
          className="absolute top-5 right-5 text-zinc-500 hover:text-zinc-950 disabled:opacity-30 p-1 rounded-lg transition cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Header + Multi-step indicator */}
        <div className="space-y-3 pr-8">
          <div className="flex items-center space-x-2 text-teal-700 text-xs font-semibold uppercase tracking-wider">
            <Lock className="w-3.5 h-3.5" />
            <span>Secure Ticket Reservation</span>
          </div>
          <h2 id="checkout-modal-title" className="text-xl sm:text-2xl font-bold text-zinc-950">
            {step === 'details' && 'Complete Your Ticket Order'}
            {step === 'reserved' && 'Tickets Reserved'}
            {step === 'expired' && 'Reservation Expired'}
            {step === 'confirmed' && 'Registration Confirmed'}
          </h2>
          <p className="text-xs text-zinc-600">
            {event.title} · {event.venue}, {event.city}
          </p>

          {(step === 'details' || step === 'reserved') && (
            <div className="flex items-center gap-3 pt-1 text-xs font-medium">
              <span className={step === 'details' ? 'text-teal-700 font-semibold' : 'text-zinc-500'}>
                1. Details & Reserve
              </span>
              <span className="text-zinc-300">/</span>
              <span className={step === 'reserved' ? 'text-teal-700 font-semibold' : 'text-zinc-400'}>
                2. Payment
              </span>
              <span className="text-zinc-300">/</span>
              <span className="text-zinc-400">3. Confirmation</span>
            </div>
          )}
        </div>

        {/* High-contrast Error Alert */}
        {error && (
          <div
            role="alert"
            className="p-3.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-lg text-xs flex items-start space-x-2 leading-relaxed"
          >
            <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Order Summary Breakdown */}
        {step !== 'confirmed' && (
          <div className="bg-zinc-50 border border-zinc-200 rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-zinc-600 uppercase tracking-wider">
                Order Summary
              </h3>
              {reservedOrder && (
                <span className="font-mono text-[11px] text-zinc-600">
                  {reservedOrder.payment_reference}
                </span>
              )}
            </div>

            <div className="space-y-2 divide-y divide-zinc-200/70">
              {selectedTickets.map(({ ticketType, quantity }) => (
                <div key={ticketType.id} className="pt-2 first:pt-0 flex justify-between text-sm">
                  <div>
                    <span className="font-semibold text-zinc-950">{ticketType.name}</span>
                    <span className="text-xs text-zinc-600 ml-2">× {quantity}</span>
                  </div>
                  <span className="font-mono text-zinc-900 tabular-nums">
                    {ticketType.price_kobo === 0
                      ? 'Free'
                      : `₦${((ticketType.price_kobo * quantity) / 100).toLocaleString()}`}
                  </span>
                </div>
              ))}
            </div>

            <div className="pt-3 border-t border-zinc-200 text-xs space-y-1.5 text-zinc-600">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span className="font-mono text-zinc-900 tabular-nums">
                  {displaySubtotalKobo === 0 ? 'Free' : `₦${(displaySubtotalKobo / 100).toLocaleString()}`}
                </span>
              </div>
              {displaySubtotalKobo > 0 && (
                <>
                  <div className="flex justify-between">
                    <span>Platform Service Fee (5%)</span>
                    <span className="font-mono text-zinc-900 tabular-nums">
                      ₦{(displayPlatformFeeKobo / 100).toLocaleString()}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Processing Fee</span>
                    <span className="font-mono text-zinc-900 tabular-nums">
                      ₦{(displayProcessingFeeKobo / 100).toLocaleString()}
                    </span>
                  </div>
                </>
              )}
              <div className="flex justify-between text-base font-bold text-teal-800 pt-2 border-t border-zinc-200">
                <span>Total Amount</span>
                <span className="font-mono tabular-nums">
                  {isFreeOrder ? 'Free' : `₦${(displayTotalKobo / 100).toLocaleString()}`}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* STEP 1: DETAILS & GATEWAY */}
        {step === 'details' && (
          <>
            {!isAuthenticated ? (
              <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-5 text-center space-y-3">
                <p className="text-sm text-zinc-700">
                  Please sign in to reserve tickets and keep your order safely tied to your account.
                </p>
                {onRequireAuth && (
                  <button
                    type="button"
                    onClick={onRequireAuth}
                    className="px-5 py-2.5 bg-teal-700 hover:bg-teal-600 text-white text-sm font-semibold rounded-lg transition cursor-pointer"
                  >
                    Sign In to Continue
                  </button>
                )}
              </div>
            ) : (
              <form onSubmit={handleReserveAndContinue} className="space-y-4">
                <div className="space-y-3">
                  <h3 className="text-xs font-semibold text-zinc-600 uppercase tracking-wider">
                    Ticket Holder Information
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-zinc-700 mb-1">Full Name</label>
                      <input
                        type="text"
                        required
                        disabled={isBusy}
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="e.g. Chidi Okonkwo"
                        className="w-full bg-white border border-zinc-300 rounded-lg px-3.5 py-2 text-sm text-zinc-950 focus:outline-none focus:border-teal-600 disabled:bg-zinc-50"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-700 mb-1">Email Address</label>
                      <input
                        type="email"
                        required
                        disabled={isBusy}
                        value={customerEmail}
                        onChange={(e) => setCustomerEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="w-full bg-white border border-zinc-300 rounded-lg px-3.5 py-2 text-sm text-zinc-950 focus:outline-none focus:border-teal-600 disabled:bg-zinc-50"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-zinc-700 mb-1">
                      Phone Number (optional)
                    </label>
                    <input
                      type="tel"
                      disabled={isBusy}
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="+234 801 234 5678"
                      className="w-full bg-white border border-zinc-300 rounded-lg px-3.5 py-2 text-sm text-zinc-950 focus:outline-none focus:border-teal-600 disabled:bg-zinc-50"
                    />
                  </div>
                </div>

                {!isFreeOrder && (
                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-zinc-600 uppercase tracking-wider">
                      Select Payment Gateway
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { id: 'bachs', label: 'Bachs.io', iconClass: 'text-cyan-700' },
                          { id: 'paystack', label: 'Paystack', iconClass: 'text-teal-700' },
                          { id: 'flutterwave', label: 'Flutterwave', iconClass: 'text-orange-700' },
                        ] as const
                      ).map((gw) => (
                        <button
                          key={gw.id}
                          type="button"
                          disabled={isBusy}
                          onClick={() => setProvider(gw.id)}
                          className={`p-3 rounded-lg border flex items-center justify-between transition cursor-pointer ${
                            provider === gw.id
                              ? 'border-teal-600 bg-teal-50 text-teal-800'
                              : 'border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300'
                          }`}
                        >
                          <div className="flex items-center space-x-1.5 min-w-0">
                            <CreditCard className={`w-4 h-4 shrink-0 ${gw.iconClass}`} />
                            <span className="text-xs font-bold truncate">{gw.label}</span>
                          </div>
                          {provider === gw.id && <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isBusy || selectedTickets.length === 0}
                  className="w-full bg-teal-700 hover:bg-teal-600 text-white font-bold py-3.5 rounded-lg shadow-sm transition disabled:opacity-50 flex items-center justify-center space-x-2 cursor-pointer"
                >
                  {busyAction === 'reserving' ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Reserving tickets...</span>
                    </>
                  ) : busyAction === 'initializing' ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Preparing {provider.toUpperCase()} checkout...</span>
                    </>
                  ) : isFreeOrder ? (
                    <span>Complete Free Registration</span>
                  ) : (
                    <>
                      <Lock className="w-4 h-4" />
                      <span>
                        Reserve & Pay ₦{(displayTotalKobo / 100).toLocaleString()}
                      </span>
                    </>
                  )}
                </button>
              </form>
            )}
          </>
        )}

        {/* STEP 2: ACTIVE RESERVATION HOLD */}
        {step === 'reserved' && reservedOrder && (
          <div className="space-y-4">
            <div
              className={`rounded-lg border p-4 flex items-center justify-between gap-4 ${
                isExpiringSoon
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-teal-50 border-teal-200 text-teal-900'
              }`}
            >
              <div className="flex items-center gap-2.5 text-xs">
                <Clock className="w-4 h-4 shrink-0" />
                <span>
                  Tickets held for you. Complete payment before the timer runs out.
                </span>
              </div>
              <span className="font-mono text-sm font-bold tabular-nums shrink-0">
                {formatCountdown(secondsRemaining)}
              </span>
            </div>

            {!authorizationUrl && (
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-zinc-600 uppercase tracking-wider">
                  Try Another Payment Gateway
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'bachs', label: 'Bachs.io' },
                      { id: 'paystack', label: 'Paystack' },
                      { id: 'flutterwave', label: 'Flutterwave' },
                    ] as const
                  ).map((gw) => (
                    <button
                      key={gw.id}
                      type="button"
                      disabled={isBusy}
                      onClick={() => setProvider(gw.id)}
                      className={`py-2 px-3 rounded-lg border text-xs font-semibold transition cursor-pointer ${
                        provider === gw.id
                          ? 'border-teal-600 bg-teal-50 text-teal-800'
                          : 'border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300'
                      }`}
                    >
                      {gw.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-2.5">
              {authorizationUrl ? (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleRedirectToGateway}
                  className="w-full bg-teal-700 hover:bg-teal-600 text-white font-bold py-3.5 rounded-lg transition disabled:opacity-50 flex items-center justify-center space-x-2 cursor-pointer"
                >
                  <Lock className="w-4 h-4" />
                  <span>
                    Continue to {provider.toUpperCase()} (₦{(displayTotalKobo / 100).toLocaleString()})
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleRetryPaymentInit}
                  className="w-full bg-teal-700 hover:bg-teal-600 text-white font-bold py-3.5 rounded-lg transition disabled:opacity-50 flex items-center justify-center space-x-2 cursor-pointer"
                >
                  {busyAction === 'initializing' ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Initializing {provider.toUpperCase()}...</span>
                    </>
                  ) : (
                    <>
                      <RefreshCw className="w-4 h-4" />
                      <span>Retry Payment with {provider.toUpperCase()}</span>
                    </>
                  )}
                </button>
              )}

              <button
                type="button"
                disabled={isBusy}
                onClick={handleCancelReservation}
                className="w-full py-2.5 text-xs font-semibold text-zinc-600 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition disabled:opacity-40 cursor-pointer"
              >
                {busyAction === 'cancelling'
                  ? 'Releasing reserved tickets...'
                  : 'Cancel Reservation & Release Tickets'}
              </button>
            </div>
          </div>
        )}

        {/* EXPIRED STATE */}
        {step === 'expired' && (
          <div className="space-y-4">
            <button
              type="button"
              onClick={handleStartNewReservation}
              className="w-full bg-teal-700 hover:bg-teal-600 text-white font-bold py-3.5 rounded-lg transition cursor-pointer"
            >
              Start New Reservation
            </button>
            <button
              type="button"
              onClick={handleClose}
              className="w-full py-2.5 text-xs font-semibold text-zinc-600 hover:text-zinc-900 cursor-pointer"
            >
              Back to Event
            </button>
          </div>
        )}

        {/* CONFIRMED FREE ORDER STATE */}
        {step === 'confirmed' && (
          <div className="space-y-5 text-center py-2">
            <div className="w-14 h-14 mx-auto rounded-full bg-emerald-50 text-emerald-700 flex items-center justify-center border border-emerald-200">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <div className="space-y-1">
              <p className="text-sm text-zinc-700">
                {confirmedTicketCount} {confirmedTicketCount === 1 ? 'ticket is' : 'tickets are'} ready in My Tickets.
              </p>
              {reservedOrder && (
                <p className="font-mono text-xs text-zinc-500">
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
              className="w-full bg-teal-700 hover:bg-teal-600 text-white font-bold py-3 rounded-lg transition cursor-pointer"
            >
              View My Tickets
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
