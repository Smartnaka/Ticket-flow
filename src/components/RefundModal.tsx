import { AlertTriangle, RefreshCw, X } from 'lucide-react';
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
      setError('Please sign in to process a refund.');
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
        throw new Error('Your session expired. Please sign in again.');
      }

      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Refund execution failed');

      onSuccess();
      onClose();
    } catch (err: any) {
      setError(err.message || 'Refund execution failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) onClose();
      }}
    >
      <div className="relative w-full max-w-md space-y-6 rounded-xl border border-zinc-200 bg-white p-6 shadow-lg">
        <button
          onClick={onClose}
          disabled={loading}
          aria-label="Close refund dialog"
          className="absolute right-4 top-4 rounded-lg p-1.5 text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-950 disabled:opacity-50"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="space-y-1 pr-6">
          <div className="flex items-center space-x-2 text-xs font-semibold uppercase tracking-wider text-amber-800">
            <AlertTriangle className="h-4 w-4" />
            <span>Process Payment Refund</span>
          </div>
          <h2 className="text-xl font-bold text-zinc-950">Refund Order #{order.id}</h2>
          <p className="text-xs text-zinc-600">
            Customer: {order.customer_name} ({order.customer_email})
          </p>
        </div>

        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-800">
            {error}
          </div>
        )}

        <div className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50 p-4 text-xs">
          <div className="flex justify-between text-zinc-600">
            <span>Payment Reference</span>
            <span className="font-mono text-zinc-950">{order.payment_reference}</span>
          </div>
          <div className="flex justify-between text-zinc-600">
            <span>Refund Amount</span>
            <span className="font-mono text-sm font-bold tabular-nums text-teal-800">
              ₦{(order.total_kobo / 100).toLocaleString()}
            </span>
          </div>
        </div>

        <form onSubmit={handleRefundSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700">Reason for Refund</label>
            <textarea
              required
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Event date changed / Customer request"
              className="w-full resize-none rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-sm text-zinc-950 focus:border-teal-600 focus:bg-white focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={loading || !reason.trim()}
            className="flex w-full items-center justify-center space-x-2 rounded-lg bg-amber-700 py-3 font-bold text-white shadow-sm transition hover:bg-amber-800 disabled:opacity-50"
          >
            {loading ? (
              <span>Processing refund...</span>
            ) : (
              <>
                <RefreshCw className="h-4 w-4" />
                <span>Confirm ₦{(order.total_kobo / 100).toLocaleString()} Refund</span>
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
};
