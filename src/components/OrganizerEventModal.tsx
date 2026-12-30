import { Plus, Trash2, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import {
  createEventInFirestore,
  EventFormPayload,
  updateEventInFirestore,
} from '../services/firestoreService';
import {
  EDITORIAL_COVER_OPTIONS,
  EVENT_CATEGORIES,
  EventCategory,
  FsEvent,
  FsEventStatus,
  FsTicketType,
} from '../types/firestore';

interface OrganizerEventModalProps {
  isOpen: boolean;
  editingEvent?: FsEvent | null;
  existingTiers?: FsTicketType[];
  onClose: () => void;
  onSaved: () => void;
}

interface TierDraft {
  id?: string;
  name: string;
  description: string;
  priceNaira: number;
  quantityAvailable: number;
  maxPerCustomer: number;
  quantitySold?: number;
}

function toDatetimeLocal(iso: string): string {
  try {
    const d = new Date(iso);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch {
    return '';
  }
}

export const OrganizerEventModal: React.FC<OrganizerEventModalProps> = ({
  isOpen,
  editingEvent,
  existingTiers = [],
  onClose,
  onSaved,
}) => {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<EventCategory>('Culture');
  const [coverImage, setCoverImage] = useState(EDITORIAL_COVER_OPTIONS[0].url);
  const [venue, setVenue] = useState('');
  const [city, setCity] = useState('Lagos');
  const [country, setCountry] = useState('Nigeria');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [status, setStatus] = useState<FsEventStatus>('PUBLISHED');
  const [maxCapacity, setMaxCapacity] = useState(200);
  const [organizerName, setOrganizerName] = useState('');
  const [tiers, setTiers] = useState<TierDraft[]>([
    { name: 'General Admission', description: 'Standard event entry', priceNaira: 10000, quantityAvailable: 100, maxPerCustomer: 5 },
  ]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    if (editingEvent) {
      setTitle(editingEvent.title);
      setDescription(editingEvent.description);
      setCategory(editingEvent.category);
      setCoverImage(editingEvent.coverImage || EDITORIAL_COVER_OPTIONS[0].url);
      setVenue(editingEvent.venue);
      setCity(editingEvent.city);
      setCountry(editingEvent.country);
      setStartDate(toDatetimeLocal(editingEvent.startDate));
      setEndDate(toDatetimeLocal(editingEvent.endDate));
      setStatus(editingEvent.status);
      setMaxCapacity(editingEvent.maxCapacity);
      setOrganizerName(editingEvent.organizerName);
      setTiers(
        existingTiers.length > 0
          ? existingTiers.map((t) => ({
              id: t.id,
              name: t.name,
              description: t.description,
              priceNaira: Math.round(t.priceKobo / 100),
              quantityAvailable: t.quantityAvailable,
              maxPerCustomer: t.maxPerCustomer,
              quantitySold: t.quantitySold,
            }))
          : [{ name: 'General Admission', description: '', priceNaira: 0, quantityAvailable: 100, maxPerCustomer: 5 }]
      );
    } else {
      const nextWeek = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      const nextWeekEnd = new Date(nextWeek.getTime() + 4 * 60 * 60 * 1000);
      setTitle('');
      setDescription('');
      setCategory('Culture');
      setCoverImage(EDITORIAL_COVER_OPTIONS[0].url);
      setVenue('');
      setCity('Lagos');
      setCountry('Nigeria');
      setStartDate(toDatetimeLocal(nextWeek.toISOString()));
      setEndDate(toDatetimeLocal(nextWeekEnd.toISOString()));
      setStatus('PUBLISHED');
      setMaxCapacity(200);
      setOrganizerName('');
      setTiers([
        { name: 'General Admission', description: 'Standard event entry', priceNaira: 10000, quantityAvailable: 150, maxPerCustomer: 5 },
      ]);
    }
  }, [isOpen, editingEvent, existingTiers]);

  if (!isOpen) return null;

  const updateTier = (idx: number, patch: Partial<TierDraft>) => {
    setTiers((prev) => prev.map((t, i) => (i === idx ? { ...t, ...patch } : t)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (title.trim().length < 2) return setError('Please enter an event title.');
    if (description.trim().length < 10) return setError('Description must be at least 10 characters.');
    if (!venue.trim() || !city.trim()) return setError('Venue and city are required.');
    if (!startDate || !endDate) return setError('Start and end date are required.');

    setSaving(true);
    try {
      const payload: EventFormPayload = {
        title,
        description,
        coverImage,
        venue,
        city,
        country,
        category,
        startDate: new Date(startDate).toISOString(),
        endDate: new Date(endDate).toISOString(),
        status,
        maxCapacity: Number(maxCapacity) || tiers.reduce((s, t) => s + Number(t.quantityAvailable || 0), 0),
        organizerName,
        ticketTypes: tiers.map((t) => ({
          id: t.id,
          name: t.name,
          description: t.description,
          priceNaira: Number(t.priceNaira) || 0,
          quantityAvailable: Number(t.quantityAvailable) || 10,
          maxPerCustomer: Number(t.maxPerCustomer) || 5,
        })),
      };

      if (editingEvent) {
        await updateEventInFirestore(editingEvent.id, payload, existingTiers);
      } else {
        await createEventInFirestore(payload);
      }
      onSaved();
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to save event.');
    } finally {
      setSaving(false);
    }
  };

  const inputCls =
    'w-full bg-white border border-slate-300 rounded-lg px-3.5 py-2.5 text-sm text-[#0F172A] focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15';
  const labelCls = 'block text-xs font-medium text-[#334155] mb-1.5';

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xl w-full max-w-2xl max-h-[92vh] overflow-y-auto">
        <div className="sticky top-0 bg-white border-b border-slate-200 px-6 sm:px-7 py-5 flex items-center justify-between z-10 rounded-t-2xl">
          <div>
            <h2 className="font-display text-xl font-bold text-[#0F172A]">
              {editingEvent ? 'Edit Event' : 'Create Event'}
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              {editingEvent
                ? 'Update event details, status, and ticket types.'
                : 'Add event details and configure your ticket types.'}
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-[#64748B] hover:text-[#0F172A] cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 sm:p-7 space-y-6">
          {error && (
            <div className="border border-red-200 bg-red-50 text-red-700 rounded-lg text-sm px-4 py-3">
              {error}
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className={labelCls}>Event Title</label>
              <input value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} maxLength={160} placeholder="e.g. Lagos Design Summit 2026" required />
            </div>

            <div className="sm:col-span-2">
              <label className={labelCls}>Description</label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                className={inputCls}
                maxLength={3000}
                placeholder="Tell attendees what to expect, schedule highlights, and entry info..."
                required
              />
            </div>

            <div>
              <label className={labelCls}>Category</label>
              <select value={category} onChange={(e) => setCategory(e.target.value as EventCategory)} className={inputCls}>
                {EVENT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            <div>
              <label className={labelCls}>Status</label>
              <select value={status} onChange={(e) => setStatus(e.target.value as FsEventStatus)} className={inputCls}>
                <option value="PUBLISHED">Published</option>
                <option value="DRAFT">Draft</option>
                <option value="COMPLETED">Completed</option>
                <option value="CANCELLED">Cancelled</option>
              </select>
            </div>

            <div>
              <label className={labelCls}>Organizer Name</label>
              <input value={organizerName} onChange={(e) => setOrganizerName(e.target.value)} className={inputCls} placeholder="e.g. Lagos Sound Club" />
            </div>

            <div>
              <label className={labelCls}>Venue</label>
              <input value={venue} onChange={(e) => setVenue(e.target.value)} className={inputCls} placeholder="e.g. Landmark Centre" required />
            </div>

            <div>
              <label className={labelCls}>City</label>
              <input value={city} onChange={(e) => setCity(e.target.value)} className={inputCls} required />
            </div>

            <div>
              <label className={labelCls}>Total Capacity</label>
              <input
                type="number"
                min={editingEvent ? Math.max(1, editingEvent.totalSold) : 1}
                value={maxCapacity}
                onChange={(e) => setMaxCapacity(Number(e.target.value))}
                className={`${inputCls} font-mono tabular-nums`}
              />
            </div>

            <div>
              <label className={labelCls}>Starts</label>
              <input type="datetime-local" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={inputCls} required />
            </div>

            <div>
              <label className={labelCls}>Ends</label>
              <input type="datetime-local" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={inputCls} required />
            </div>

            <div className="sm:col-span-2 space-y-2">
              <label className={labelCls}>Cover Image</label>
              <div className="grid grid-cols-5 gap-2">
                {EDITORIAL_COVER_OPTIONS.map((opt) => (
                  <button
                    key={opt.url}
                    type="button"
                    onClick={() => setCoverImage(opt.url)}
                    className={`aspect-[16/10] rounded-lg overflow-hidden border-2 transition-all cursor-pointer ${
                      coverImage === opt.url
                        ? 'border-[#1D4ED8] ring-2 ring-[#1D4ED8]/20'
                        : 'border-slate-200 opacity-75 hover:opacity-100'
                    }`}
                    title={opt.label}
                  >
                    <img src={opt.url} alt={opt.label} className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
              <input
                type="url"
                value={coverImage}
                onChange={(e) => setCoverImage(e.target.value)}
                placeholder="Or paste an https:// image URL"
                className={`${inputCls} text-xs mt-2`}
              />
            </div>
          </div>

          <div className="pt-5 border-t border-slate-200 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-[#0F172A]">Ticket Types</h3>
              <button
                type="button"
                onClick={() =>
                  setTiers((prev) => [
                    ...prev,
                    { name: '', description: '', priceNaira: 0, quantityAvailable: 50, maxPerCustomer: 5 },
                  ])
                }
                className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-[#0F172A] rounded-lg flex items-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Ticket Type</span>
              </button>
            </div>

            <div className="space-y-3">
              {tiers.map((tier, idx) => (
                <div key={tier.id || idx} className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                  <div className="grid sm:grid-cols-12 gap-3 items-end">
                    <div className="sm:col-span-5">
                      <label className={labelCls}>Name</label>
                      <input
                        value={tier.name}
                        onChange={(e) => updateTier(idx, { name: e.target.value })}
                        placeholder="e.g. General Admission"
                        className={inputCls}
                        required
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className={labelCls}>Price (₦)</label>
                      <input
                        type="number"
                        min={0}
                        value={tier.priceNaira}
                        onChange={(e) => updateTier(idx, { priceNaira: Number(e.target.value) })}
                        className={`${inputCls} font-mono tabular-nums`}
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className={labelCls}>Quantity</label>
                      <input
                        type="number"
                        min={Math.max(1, tier.quantitySold || 0)}
                        value={tier.quantityAvailable}
                        onChange={(e) => updateTier(idx, { quantityAvailable: Number(e.target.value) })}
                        className={`${inputCls} font-mono tabular-nums`}
                      />
                    </div>
                    <div className="sm:col-span-1 flex justify-end">
                      {!tier.id && tiers.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setTiers((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-2.5 text-[#64748B] hover:text-[#DC2626] cursor-pointer"
                          aria-label="Remove ticket type"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="grid sm:grid-cols-12 gap-3">
                    <div className="sm:col-span-9">
                      <input
                        value={tier.description}
                        onChange={(e) => updateTier(idx, { description: e.target.value })}
                        placeholder="What's included (optional)"
                        className={inputCls}
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <input
                        type="number"
                        min={1}
                        max={50}
                        value={tier.maxPerCustomer}
                        onChange={(e) => updateTier(idx, { maxPerCustomer: Number(e.target.value) })}
                        title="Max tickets per order"
                        placeholder="Max/order"
                        className={`${inputCls} font-mono tabular-nums`}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 text-sm font-medium text-[#475569] hover:text-[#0F172A] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 text-sm font-semibold bg-[#1D4ED8] hover:bg-[#1E40AF] text-white rounded-lg disabled:opacity-50 transition-colors cursor-pointer"
            >
              {saving ? 'Saving...' : editingEvent ? 'Save Changes' : 'Publish Event'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
