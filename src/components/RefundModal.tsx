import { AlertCircle, RefreshCw, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { Order } from '../types';

interface RefundModalProps {
  isOpen: boolean;
  onClose: () => void;
  order: Order | null;
  token: string | null;
  onSuccess: () => void;
  onAuthExpired?: () => void;
}

export const RefundModal: React.FC<RefundModalProps> = ({
  isOpen,
  onClose,
  order,
  token,
  onSuccess,
  onAuthExpired,
}) => {
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen) {
      setReason('');
      setError('');
    }
  }, [isOpen, order?.id]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, loading, onClose]);

  if (!isOpen || !order) return null;

  const handleRefundSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) {
      setError('Sign in to process a refund.');
      return;
    }
    setError('');
    setLoading(true);

    try {
      const res = await fetch('/api/refunds', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          order_id: order.id,
          reason: reason.trim(),
          amount_kobo: order.total_kobo,
        }),
      });

      if (res.status === 401) {
        onAuthExpired?.();
        throw new Error('Your session expired. Sign in again to continue.');
      }

      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Could not process refund.');

      onSuccess();
      onClose();
    } catch (err: any) {
      setError(err.message || 'Could not process refund.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0C1421]/60 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="refund-modal-title"
    >
      <div className="relative w-full max-w-md space-y-6 rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)] p-6">
        <button
          type="button"
          onClick={onClose}
          disabled={loading}
          aria-label="Close refund dialog"
          className="absolute right-3 top-3 flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-md)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg)] hover:text-[var(--text)] disabled:opacity-50"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>

        <div className="space-y-1 pr-10">
          <h2 id="refund-modal-title" className="font-display text-2xl font-bold text-[var(--text)]">
            Refund order {order.id}
          </h2>
          <p className="text-sm text-[var(--text-muted)]">
            {order.customer_name} ({order.customer_email})
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-[var(--radius-md)] bg-[var(--danger-soft)] p-3.5 text-sm font-medium text-[var(--danger)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <dl className="space-y-2 rounded-[var(--radius-md)] bg-[var(--bg)] p-4 text-sm">
          <div className="flex justify-between gap-4">
            <dt className="text-[var(--text-muted)]">Payment reference</dt>
            <dd className="font-mono text-xs text-[var(--text)]">{order.payment_reference}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-[var(--text-muted)]">Refund amount</dt>
            <dd className="font-mono font-bold tabular-nums text-[var(--text)]">
              ₦{(order.total_kobo / 100).toLocaleString()}
            </dd>
          </div>
        </dl>

        <form onSubmit={handleRefundSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="refund-reason"
              className="mb-1.5 block text-sm font-medium text-[var(--text)]"
            >
              Reason for refund
            </label>
            <textarea
              id="refund-reason"
              required
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Event rescheduled or attendee requested cancellation"
              className="w-full resize-none rounded-[var(--radius-md)] border border-[var(--line-strong)] bg-[var(--surface)] px-3.5 py-2.5 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)]"
            />
          </div>

          <button
            type="submit"
            disabled={loading || !reason.trim()}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--danger)] px-4 py-3 text-sm font-semibold text-white transition-opacity duration-150 hover:opacity-90 disabled:opacity-50"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            <span>
              {loading
                ? 'Processing refund...'
                : `Confirm ₦${(order.total_kobo / 100).toLocaleString()} refund`}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
};
