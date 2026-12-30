import React, { useState } from 'react';
import { X } from 'lucide-react';

type TicketTier = {
  id: string;
  name: string;
  description?: string;
  price_kobo: number;
  quantity_available: number;
  quantity_sold: number;
  quantity_reserved: number;
  max_per_customer: number;
  sales_start: string;
  sales_end: string;
  is_active: boolean;
};

interface Props {
  eventId: string;
  eventTitle: string;
  ticketTypes: TicketTier[];
  token: string | null;
  onClose: () => void;
  onSaved: () => void;
}

const inputClass = 'min-h-[42px] w-full rounded-lg border border-[var(--line-strong)] bg-[var(--surface)] px-3 text-sm text-[var(--text)]';

export function OrganizerTicketTierManager({ eventId, eventTitle, ticketTypes, token, onClose, onSaved }: Props) {
  const [drafts, setDrafts] = useState<Record<string, TicketTier>>(
    Object.fromEntries(ticketTypes.map((tier) => [tier.id, { ...tier }]))
  );
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const update = (id: string, field: keyof TicketTier, value: string | number | boolean) => {
    setDrafts((current) => ({ ...current, [id]: { ...current[id], [field]: value } }));
  };

  const save = async (tier: TicketTier) => {
    if (!token) { setError('Your session has expired. Sign in again.'); return; }
    setSavingId(tier.id);
    setError('');
    setSuccess('');
    try {
      const response = await fetch(`/api/ticket-types/${encodeURIComponent(tier.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name: tier.name,
          description: tier.description || '',
          price_kobo: Math.round(Number(tier.price_kobo)),
          quantity_available: Number(tier.quantity_available),
          max_per_customer: Number(tier.max_per_customer),
          is_active: tier.is_active,
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error || 'Could not update ticket tier.');
      setSuccess(`${tier.name} saved.`);
      onSaved();
    } catch (err: any) {
      setError(err?.message || 'Could not update ticket tier.');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#0C1421]/60 p-4" role="dialog" aria-modal="true" aria-labelledby="ticket-tier-title">
      <section className="my-6 w-full max-w-3xl space-y-5 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-7">
        <header className="flex items-start justify-between gap-4">
          <div>
            <h2 id="ticket-tier-title" className="text-xl font-bold text-[var(--text)]">Manage ticket tiers</h2>
            <p className="mt-1 text-sm text-[var(--text-muted)]">{eventTitle}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close ticket tier manager" className="rounded-lg p-2 hover:bg-[var(--bg)]"><X size={20} /></button>
        </header>
        {error && <p role="alert" className="rounded-lg bg-[var(--danger-soft)] p-3 text-sm text-[var(--danger)]">{error}</p>}
        {success && <p role="status" className="rounded-lg bg-[var(--success-soft)] p-3 text-sm text-[var(--success)]">{success}</p>}
        {ticketTypes.length === 0 ? <p className="text-sm text-[var(--text-muted)]">No ticket tiers found for this event.</p> : ticketTypes.map((tier) => {
          const draft = drafts[tier.id] || tier;
          const soldOrHeld = tier.quantity_sold + tier.quantity_reserved;
          return (
            <article key={tier.id} className="space-y-4 rounded-xl border border-[var(--line)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-semibold text-[var(--text)]">{tier.name}</h3>
                  <p className="text-xs text-[var(--text-muted)]">{tier.quantity_sold} sold · {tier.quantity_reserved} reserved · {Math.max(0, tier.quantity_available - soldOrHeld)} available</p>
                </div>
                <label className="flex items-center gap-2 text-sm text-[var(--text)]">
                  <input type="checkbox" checked={draft.is_active} onChange={(e) => update(tier.id, 'is_active', e.target.checked)} />
                  Active for sale
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-medium text-[var(--text-muted)]">Tier name
                  <input className={inputClass} value={draft.name} onChange={(e) => update(tier.id, 'name', e.target.value)} />
                </label>
                <label className="text-xs font-medium text-[var(--text-muted)]">Price (₦)
                  <input className={inputClass} type="number" min="0" step="0.01" value={draft.price_kobo / 100} onChange={(e) => update(tier.id, 'price_kobo', Math.round(Number(e.target.value) * 100))} />
                </label>
                <label className="text-xs font-medium text-[var(--text-muted)]">Total quantity
                  <input className={inputClass} type="number" min={soldOrHeld} step="1" value={draft.quantity_available} onChange={(e) => update(tier.id, 'quantity_available', Number(e.target.value))} />
                </label>
                <label className="text-xs font-medium text-[var(--text-muted)]">Max per customer
                  <input className={inputClass} type="number" min="1" max={draft.quantity_available} step="1" value={draft.max_per_customer} onChange={(e) => update(tier.id, 'max_per_customer', Number(e.target.value))} />
                </label>
              </div>
              <label className="block text-xs font-medium text-[var(--text-muted)]">Description
                <textarea className={inputClass + ' mt-1 py-2'} rows={2} value={draft.description || ''} onChange={(e) => update(tier.id, 'description', e.target.value)} />
              </label>
              <div className="flex justify-end">
                <button type="button" disabled={savingId === tier.id} onClick={() => save(draft)} className="min-h-[40px] rounded-lg bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--accent-ink)] disabled:opacity-50">
                  {savingId === tier.id ? 'Saving…' : 'Save changes'}
                </button>
              </div>
            </article>
          );
        })}
        <footer className="flex justify-end"><button type="button" onClick={onClose} className="min-h-[40px] rounded-lg border border-[var(--line)] px-4 text-sm font-medium text-[var(--text)]">Close</button></footer>
      </section>
    </div>
  );
}
