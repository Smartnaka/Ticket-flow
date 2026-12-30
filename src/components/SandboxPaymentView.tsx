import { AlertCircle, CheckCircle2, CreditCard, Loader2, Lock, XCircle } from 'lucide-react';
import React, { useState } from 'react';
import { Order } from '../types';

interface SandboxPaymentViewProps {
  order: Order;
  provider: string;
  token: string | null;
  onRefreshToken?: () => Promise<string | null>;
  onSuccess: (order: Order, ticketCount: number) => void;
  onCancelled: (message: string) => void;
  onAuthExpired: () => void;
}

const PROVIDER_DISPLAY: Record<string, string> = {
  paystack: 'Paystack',
  flutterwave: 'Flutterwave',
  bachs: 'Bachs.io',
};

export const SandboxPaymentView: React.FC<SandboxPaymentViewProps> = ({
  order,
  provider,
  token,
  onRefreshToken,
  onSuccess,
  onCancelled,
  onAuthExpired,
}) => {
  const [busy, setBusy] = useState<'success' | 'failed' | 'cancel' | null>(null);
  const [error, setError] = useState('');

  const providerLabel = PROVIDER_DISPLAY[provider.toLowerCase()] || 'Paystack';

  const handleComplete = async (outcome: 'success' | 'failed' | 'cancel') => {
    if (busy) return;
    setBusy(outcome);
    setError('');

    try {
      const authToken = (onRefreshToken ? await onRefreshToken() : null) || token;
      if (!authToken) {
        onAuthExpired();
        return;
      }

      const res = await fetch('/api/payments/sandbox/complete', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          reference: order.payment_reference,
          provider,
          outcome,
        }),
      });

      if (res.status === 401) {
        onAuthExpired();
        return;
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Unable to process test payment.');
      }

      if (outcome === 'success') {
        const count = Array.isArray(data.tickets) ? data.tickets.length : 1;
        onSuccess(data.order || order, count);
      } else if (outcome === 'failed') {
        onCancelled('Test payment declined. Reserved tickets have been released.');
      } else {
        onCancelled('Checkout cancelled. Reserved tickets have been released.');
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to complete test payment.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="animate-view-enter mx-auto my-12 max-w-lg px-4">
      <div className="overflow-hidden rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)]">
        <div className="flex flex-wrap items-center justify-between gap-3 bg-[var(--info-soft)] px-6 py-4">
          <div className="flex items-center gap-3">
            <CreditCard className="h-5 w-5 shrink-0 text-[var(--info)]" aria-hidden="true" />
            <div>
              <h1 className="font-display text-lg font-bold text-[var(--text)]">
                {providerLabel} test checkout
              </h1>
              <p className="text-xs font-medium text-[var(--info)]">
                Development mode. No card is charged.
              </p>
            </div>
          </div>
          <span className="rounded-[var(--radius-sm)] bg-[var(--surface)] px-2.5 py-1 text-xs font-semibold text-[var(--info)]">
            Test mode
          </span>
        </div>

        <div className="space-y-5 p-6">
          <dl className="space-y-2.5 rounded-[var(--radius-md)] bg-[var(--bg)] p-4 text-sm">
            <div className="flex items-center justify-between gap-4">
              <dt className="text-[var(--text-muted)]">Event</dt>
              <dd className="truncate font-semibold text-[var(--text)]">
                {order.event_title || 'Event order'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-[var(--text-muted)]">Reference</dt>
              <dd className="font-mono text-xs text-[var(--text)]">{order.payment_reference}</dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-[var(--text-muted)]">Customer</dt>
              <dd className="truncate text-[var(--text)]">{order.customer_email}</dd>
            </div>
            <div className="flex items-center justify-between border-t border-[var(--line)] pt-3 text-base font-bold text-[var(--text)]">
              <dt>Amount due</dt>
              <dd className="font-mono tabular-nums text-[var(--accent)]">
                ₦{(order.total_kobo / 100).toLocaleString()}
              </dd>
            </div>
          </dl>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-[var(--radius-md)] bg-[var(--danger-soft)] p-3.5 text-sm font-medium text-[var(--danger)]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <p className="text-sm leading-relaxed text-[var(--text-muted)]">
            Live payment keys are not configured in this environment. Choose an outcome below to test receipt and QR pass delivery.
          </p>

          <div className="space-y-2.5">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => handleComplete('success')}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--accent)] px-4 py-3 text-sm font-semibold text-[var(--accent-ink)] transition-colors duration-150 hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              {busy === 'success' ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Confirming payment and issuing passes...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <span>Simulate successful payment</span>
                </>
              )}
            </button>

            <button
              type="button"
              disabled={busy !== null}
              onClick={() => handleComplete('failed')}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--danger-soft)] px-4 py-2.5 text-sm font-semibold text-[var(--danger)] transition-colors duration-150 hover:opacity-90 disabled:opacity-50"
            >
              {busy === 'failed' ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <XCircle className="h-4 w-4" aria-hidden="true" />
              )}
              <span>Simulate declined payment</span>
            </button>

            <button
              type="button"
              disabled={busy !== null}
              onClick={() => handleComplete('cancel')}
              className="min-h-[44px] w-full rounded-[var(--radius-md)] px-4 py-2.5 text-sm font-medium text-[var(--text-muted)] transition-colors hover:bg-[var(--bg)] hover:text-[var(--text)] disabled:opacity-50"
            >
              {busy === 'cancel' ? 'Releasing reserved tickets...' : 'Cancel and release tickets'}
            </button>
          </div>

          <div className="flex items-center justify-center gap-1.5 pt-1 text-xs text-[var(--text-muted)]">
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Protected checkout flow</span>
          </div>
        </div>
      </div>
    </div>
  );
};
