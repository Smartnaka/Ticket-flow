import { Plus, Trash2, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { Event, EventStatus } from '../types';

interface OrganizerCreateEventModalProps {
  isOpen: boolean;
  onClose: () => void;
  token: string | null;
  onSuccess: () => void;
  editingEvent?: (Event & { ticket_types?: any[] }) | null;
  onAuthExpired?: () => void;
}

function toDateTimeLocal(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const offset = d.getTimezoneOffset();
  const local = new Date(d.getTime() - offset * 60000);
  return local.toISOString().slice(0, 16);
}

const DEFAULT_TIERS = [
  { name: 'Regular Pass', price: '5000', quantity: '100', max_per_customer: '5', description: 'Standard admission pass' },
  { name: 'VIP Pass', price: '15000', quantity: '50', max_per_customer: '3', description: 'VIP seating and lounge access' },
];

export const OrganizerCreateEventModal: React.FC<OrganizerCreateEventModalProps> = ({
  isOpen,
  onClose,
  token,
  onSuccess,
  editingEvent,
  onAuthExpired,
}) => {
  const isEditMode = Boolean(editingEvent);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Technology & AI');
  const [description, setDescription] = useState('');
  const [coverImage, setCoverImage] = useState('');
  const [venue, setVenue] = useState('');
  const [location, setLocation] = useState('');
  const [city, setCity] = useState('Lagos');
  const [country, setCountry] = useState('Nigeria');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [maxCapacity, setMaxCapacity] = useState('500');
  const [status, setStatus] = useState<EventStatus>('PUBLISHED');
  const [ticketTypes, setTicketTypes] = useState(DEFAULT_TIERS);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    if (editingEvent) {
      setTitle(editingEvent.title || '');
      setCategory(editingEvent.category || 'Technology & AI');
      setDescription(editingEvent.description || '');
      setCoverImage(editingEvent.cover_image || '');
      setVenue(editingEvent.venue || '');
      setLocation(editingEvent.location || `${editingEvent.venue || ''}, ${editingEvent.city || ''}`.replace(/^,\s*|,\s*$/g, ''));
      setCity(editingEvent.city || 'Lagos');
      setCountry(editingEvent.country || 'Nigeria');
      setStartDate(toDateTimeLocal(editingEvent.start_date));
      setEndDate(toDateTimeLocal(editingEvent.end_date));
      setMaxCapacity(String(editingEvent.max_capacity || 500));
      setStatus(editingEvent.status || 'PUBLISHED');
    } else {
      setTitle('');
      setCategory('Technology & AI');
      setDescription('');
      setCoverImage('');
      setVenue('');
      setLocation('');
      setCity('Lagos');
      setCountry('Nigeria');
      setStartDate(toDateTimeLocal(new Date(Date.now() + 7 * 86400000).toISOString()));
      setEndDate(toDateTimeLocal(new Date(Date.now() + 7 * 86400000 + 4 * 3600000).toISOString()));
      setMaxCapacity('500');
      setStatus('PUBLISHED');
      setTicketTypes(DEFAULT_TIERS);
    }
  }, [isOpen, editingEvent]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, loading, onClose]);

  if (!isOpen) return null;

  const handleAddTicketType = () => {
    setTicketTypes((prev) => [
      ...prev,
      { name: 'VVIP Pass', price: '30000', quantity: '20', max_per_customer: '2', description: 'All-access pass' },
    ]);
  };

  const handleRemoveTicketType = (index: number) => {
    setTicketTypes((prev) => prev.filter((_, i) => i !== index));
  };

  const handleTicketTypeChange = (index: number, field: string, value: string) => {
    setTicketTypes((prev) => {
      const copy = [...prev];
      copy[index] = { ...copy[index], [field]: value };
      return copy;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) {
      setError('Please sign in to save this event.');
      return;
    }

    const startIso = startDate ? new Date(startDate).toISOString() : '';
    const endIso = endDate ? new Date(endDate).toISOString() : '';
    if (!startIso || !endIso || new Date(endIso) <= new Date(startIso)) {
      setError('End date & time must be after the start date & time.');
      return;
    }

    const resolvedLocation = location.trim() || `${venue.trim()}, ${city.trim()}`;

    setError('');
    setLoading(true);

    try {
      const payload = isEditMode
        ? {
            title: title.trim(),
            category,
            description: description.trim(),
            cover_image: coverImage.trim(),
            venue: venue.trim(),
            location: resolvedLocation,
            city: city.trim(),
            country: country.trim(),
            start_date: startIso,
            end_date: endIso,
            max_capacity: Number(maxCapacity) || 500,
            status,
          }
        : {
            title: title.trim(),
            category,
            description: description.trim(),
            cover_image:
              coverImage.trim() ||
              'https://images.unsplash.com/photo-1540575467063-178a50c2df87?auto=format&fit=crop&w=1200&q=80',
            venue: venue.trim(),
            location: resolvedLocation,
            city: city.trim(),
            country: country.trim(),
            start_date: startIso,
            end_date: endIso,
            max_capacity: Number(maxCapacity) || 500,
            ticket_types: ticketTypes.map((tt) => ({
              ...tt,
              price: Number(tt.price),
              quantity: Number(tt.quantity),
              max_per_customer: Number(tt.max_per_customer) || 5,
            })),
          };

      const res = await fetch(isEditMode ? `/api/events/${encodeURIComponent(editingEvent!.id)}` : '/api/events', {
        method: isEditMode ? 'PATCH' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      if (res.status === 401) {
        onAuthExpired?.();
        throw new Error('Your session expired. Please sign in again.');
      }

      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || (isEditMode ? 'Failed to update event' : 'Failed to create event'));

      onSuccess();
      onClose();
    } catch (err: any) {
      setError(err.message || 'Unable to save event.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-zinc-950/50 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) onClose();
      }}
    >
      <div className="relative my-8 w-full max-w-3xl space-y-6 rounded-xl border border-zinc-200 bg-white p-6 shadow-lg sm:p-8">
        <button
          onClick={onClose}
          disabled={loading}
          aria-label="Close modal"
          className="absolute right-5 top-5 rounded-lg p-1.5 text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-950 disabled:opacity-50"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="space-y-1 pr-8">
          <h2 className="text-xl font-bold text-zinc-950 sm:text-2xl">
            {isEditMode ? 'Edit Event' : 'Publish New Event'}
          </h2>
          <p className="text-xs text-zinc-600">
            {isEditMode
              ? 'Update schedule, venue details, or publishing status.'
              : 'Configure event details and ticket pricing tiers.'}
          </p>
        </div>

        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 p-3.5 text-xs font-medium text-rose-800">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="space-y-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-700">1. Event Overview</h3>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700">Event Title</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. West Africa Tech Summit 2026"
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-sm text-zinc-950 focus:border-teal-600 focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700">Category</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-sm text-zinc-950 focus:border-teal-600 focus:bg-white focus:outline-none"
                >
                  <option value="Technology & AI">Technology & AI</option>
                  <option value="Music & Concerts">Music & Concerts</option>
                  <option value="Business & Finance">Business & Finance</option>
                  <option value="Arts & Culture">Arts & Culture</option>
                  <option value="Sports">Sports</option>
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700">Event Description</label>
              <textarea
                required
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe keynotes, speakers, schedule, and what attendees can expect..."
                className="w-full resize-none rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-sm text-zinc-950 focus:border-teal-600 focus:bg-white focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700">Venue Name</label>
                <input
                  type="text"
                  required
                  value={venue}
                  onChange={(e) => setVenue(e.target.value)}
                  placeholder="Eko Hotel Grand Ballroom"
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-sm text-zinc-950 focus:border-teal-600 focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700">Street Address / Area</label>
                <input
                  type="text"
                  required
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Plot 1415 Adetokunbo Ademola St, VI"
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-sm text-zinc-950 focus:border-teal-600 focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700">City</label>
                <input
                  type="text"
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Lagos"
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-sm text-zinc-950 focus:border-teal-600 focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700">Country</label>
                <input
                  type="text"
                  required
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  placeholder="Nigeria"
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-sm text-zinc-950 focus:border-teal-600 focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700">Max Capacity</label>
                <input
                  type="number"
                  required
                  min="1"
                  value={maxCapacity}
                  onChange={(e) => setMaxCapacity(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 font-mono text-sm tabular-nums text-zinc-950 focus:border-teal-600 focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700">Cover Image URL</label>
                <input
                  type="url"
                  value={coverImage}
                  onChange={(e) => setCoverImage(e.target.value)}
                  placeholder="https://images.unsplash.com/..."
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-sm text-zinc-950 focus:border-teal-600 focus:bg-white focus:outline-none"
                />
              </div>

              {isEditMode && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-700">Event Status</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as EventStatus)}
                    className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-sm text-zinc-950 focus:border-teal-600 focus:bg-white focus:outline-none"
                  >
                    <option value="PUBLISHED">Published (Visible & On Sale)</option>
                    <option value="DRAFT">Draft (Hidden)</option>
                    <option value="COMPLETED">Completed</option>
                    <option value="CANCELLED">Cancelled</option>
                  </select>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700">Start Date & Time</label>
                <input
                  type="datetime-local"
                  required
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-sm text-zinc-950 focus:border-teal-600 focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-700">End Date & Time</label>
                <input
                  type="datetime-local"
                  required
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-sm text-zinc-950 focus:border-teal-600 focus:bg-white focus:outline-none"
                />
              </div>
            </div>
          </div>

          {!isEditMode && (
            <div className="space-y-4 border-t border-zinc-200 pt-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-700">
                  2. Ticket Pricing & Inventory Tiers
                </h3>
                <button
                  type="button"
                  onClick={handleAddTicketType}
                  className="flex items-center space-x-1 text-xs font-semibold text-teal-700 hover:text-teal-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Ticket Tier</span>
                </button>
              </div>

              <div className="space-y-3">
                {ticketTypes.map((tt, idx) => (
                  <div key={idx} className="relative space-y-3 rounded-lg border border-zinc-200 bg-zinc-50 p-4">
                    {ticketTypes.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveTicketType(idx)}
                        aria-label="Remove ticket tier"
                        className="absolute right-3 top-3 text-zinc-500 transition hover:text-rose-700"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                      <div className="sm:col-span-2">
                        <label className="mb-1 block text-[11px] font-medium text-zinc-700">Tier Name</label>
                        <input
                          type="text"
                          required
                          value={tt.name}
                          onChange={(e) => handleTicketTypeChange(idx, 'name', e.target.value)}
                          placeholder="e.g. VIP Pass"
                          className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs text-zinc-950"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-zinc-700">Price (₦)</label>
                        <input
                          type="number"
                          required
                          min="0"
                          value={tt.price}
                          onChange={(e) => handleTicketTypeChange(idx, 'price', e.target.value)}
                          placeholder="15000"
                          className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-1.5 font-mono text-xs tabular-nums text-zinc-950"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-zinc-700">Quantity</label>
                        <input
                          type="number"
                          required
                          min="1"
                          value={tt.quantity}
                          onChange={(e) => handleTicketTypeChange(idx, 'quantity', e.target.value)}
                          placeholder="100"
                          className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-1.5 font-mono text-xs tabular-nums text-zinc-950"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-3 border-t border-zinc-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="rounded-lg border border-zinc-300 px-5 py-2.5 text-sm font-semibold text-zinc-700 transition hover:bg-zinc-50 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="rounded-lg bg-teal-700 px-6 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-teal-800 disabled:opacity-50"
            >
              {loading
                ? isEditMode
                  ? 'Saving Changes...'
                  : 'Creating Event...'
                : isEditMode
                ? 'Save Changes'
                : 'Publish Event Live'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
