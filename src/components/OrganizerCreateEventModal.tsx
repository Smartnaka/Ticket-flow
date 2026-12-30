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

const FIELD_CLASS =
  'min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--line-strong)] bg-[var(--surface)] px-3.5 py-2 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)]';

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
      setError('Sign in to save this event.');
      return;
    }

    const startIso = startDate ? new Date(startDate).toISOString() : '';
    const endIso = endDate ? new Date(endDate).toISOString() : '';
    if (!startIso || !endIso || new Date(endIso) <= new Date(startIso)) {
      setError('End date and time must be after the start date and time.');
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
            cover_image: coverImage.trim() || '/images/tech-summit.jpg',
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
        throw new Error('Your session expired. Sign in again to save changes.');
      }

      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || (isEditMode ? 'Could not update event.' : 'Could not create event.'));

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
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#0C1421]/60 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-event-title"
    >
      <div className="relative my-8 w-full max-w-3xl space-y-6 rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-8">
        <button
          type="button"
          onClick={onClose}
          disabled={loading}
          aria-label="Close modal"
          className="absolute right-4 top-4 flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-md)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg)] hover:text-[var(--text)] disabled:opacity-50"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>

        <div className="space-y-1 pr-10">
          <h2 id="create-event-title" className="font-display text-2xl font-bold text-[var(--text)]">
            {isEditMode ? 'Edit event' : 'Create event'}
          </h2>
          <p className="text-sm text-[var(--text-muted)]">
            {isEditMode
              ? 'Update schedule, venue details, or publishing status.'
              : 'Set up the event listing and ticket tiers.'}
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-[var(--radius-md)] bg-[var(--danger-soft)] p-3.5 text-sm font-medium text-[var(--danger)]"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-7">
          <div className="space-y-4">
            <h3 className="font-display text-lg font-semibold text-[var(--text)]">Event details</h3>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="evt-title" className="mb-1.5 block text-sm font-medium text-[var(--text)]">
                  Event title
                </label>
                <input
                  id="evt-title"
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="West Africa Tech Summit 2026"
                  className={FIELD_CLASS}
                />
              </div>

              <div>
                <label htmlFor="evt-category" className="mb-1.5 block text-sm font-medium text-[var(--text)]">
                  Category
                </label>
                <select
                  id="evt-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className={FIELD_CLASS}
                >
                  <option value="Technology & AI">Technology &amp; AI</option>
                  <option value="Music & Concerts">Music &amp; Concerts</option>
                  <option value="Business & Finance">Business &amp; Finance</option>
                  <option value="Arts & Culture">Arts &amp; Culture</option>
                  <option value="Sports">Sports</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="evt-desc" className="mb-1.5 block text-sm font-medium text-[var(--text)]">
                Description
              </label>
              <textarea
                id="evt-desc"
                required
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Share the schedule, lineup, and what guests should know before attending."
                className="w-full resize-none rounded-[var(--radius-md)] border border-[var(--line-strong)] bg-[var(--surface)] px-3.5 py-2.5 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)]"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="evt-venue" className="mb-1.5 block text-sm font-medium text-[var(--text)]">
                  Venue name
                </label>
                <input
                  id="evt-venue"
                  type="text"
                  required
                  value={venue}
                  onChange={(e) => setVenue(e.target.value)}
                  placeholder="Eko Hotel Grand Ballroom"
                  className={FIELD_CLASS}
                />
              </div>

              <div>
                <label htmlFor="evt-location" className="mb-1.5 block text-sm font-medium text-[var(--text)]">
                  Street address or area
                </label>
                <input
                  id="evt-location"
                  type="text"
                  required
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Plot 1415 Adetokunbo Ademola St, VI"
                  className={FIELD_CLASS}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="evt-city" className="mb-1.5 block text-sm font-medium text-[var(--text)]">
                  City
                </label>
                <input
                  id="evt-city"
                  type="text"
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Lagos"
                  className={FIELD_CLASS}
                />
              </div>

              <div>
                <label htmlFor="evt-country" className="mb-1.5 block text-sm font-medium text-[var(--text)]">
                  Country
                </label>
                <input
                  id="evt-country"
                  type="text"
                  required
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  placeholder="Nigeria"
                  className={FIELD_CLASS}
                />
              </div>

              <div>
                <label htmlFor="evt-capacity" className="mb-1.5 block text-sm font-medium text-[var(--text)]">
                  Max capacity
                </label>
                <input
                  id="evt-capacity"
                  type="number"
                  required
                  min="1"
                  value={maxCapacity}
                  onChange={(e) => setMaxCapacity(e.target.value)}
                  className={`${FIELD_CLASS} font-mono tabular-nums`}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="evt-cover" className="mb-1.5 block text-sm font-medium text-[var(--text)]">
                  Cover image URL (optional)
                </label>
                <input
                  id="evt-cover"
                  type="text"
                  value={coverImage}
                  onChange={(e) => setCoverImage(e.target.value)}
                  placeholder="https://example.com/poster.jpg"
                  className={FIELD_CLASS}
                />
              </div>

              {isEditMode && (
                <div>
                  <label htmlFor="evt-status" className="mb-1.5 block text-sm font-medium text-[var(--text)]">
                    Status
                  </label>
                  <select
                    id="evt-status"
                    value={status}
                    onChange={(e) => setStatus(e.target.value as EventStatus)}
                    className={FIELD_CLASS}
                  >
                    <option value="PUBLISHED">Published (visible and on sale)</option>
                    <option value="DRAFT">Draft (hidden)</option>
                    <option value="COMPLETED">Completed</option>
                    <option value="CANCELLED">Cancelled</option>
                  </select>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="evt-start" className="mb-1.5 block text-sm font-medium text-[var(--text)]">
                  Start date and time
                </label>
                <input
                  id="evt-start"
                  type="datetime-local"
                  required
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className={FIELD_CLASS}
                />
              </div>

              <div>
                <label htmlFor="evt-end" className="mb-1.5 block text-sm font-medium text-[var(--text)]">
                  End date and time
                </label>
                <input
                  id="evt-end"
                  type="datetime-local"
                  required
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className={FIELD_CLASS}
                />
              </div>
            </div>
          </div>

          {!isEditMode && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <h3 className="font-display text-lg font-semibold text-[var(--text)]">Ticket tiers</h3>
                <button
                  type="button"
                  onClick={handleAddTicketType}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-[var(--radius-sm)] px-3 py-1.5 text-sm font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent-soft)]"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Add tier</span>
                </button>
              </div>

              <div className="space-y-3">
                {ticketTypes.map((tt, idx) => (
                  <div
                    key={idx}
                    className="relative space-y-3 rounded-[var(--radius-md)] bg-[var(--bg)] p-4"
                  >
                    {ticketTypes.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveTicketType(idx)}
                        aria-label={`Remove ${tt.name || 'ticket tier'}`}
                        className="absolute right-2 top-2 flex min-h-[40px] min-w-[40px] items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] transition-colors hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}

                    <div className="grid grid-cols-1 gap-3 pr-8 sm:grid-cols-4">
                      <div className="sm:col-span-2">
                        <label className="mb-1 block text-xs font-medium text-[var(--text)]">
                          Tier name
                        </label>
                        <input
                          type="text"
                          required
                          value={tt.name}
                          onChange={(e) => handleTicketTypeChange(idx, 'name', e.target.value)}
                          placeholder="VIP Pass"
                          className={FIELD_CLASS}
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-medium text-[var(--text)]">
                          Price (₦)
                        </label>
                        <input
                          type="number"
                          required
                          min="0"
                          value={tt.price}
                          onChange={(e) => handleTicketTypeChange(idx, 'price', e.target.value)}
                          placeholder="15000"
                          className={`${FIELD_CLASS} font-mono tabular-nums`}
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-medium text-[var(--text)]">
                          Quantity
                        </label>
                        <input
                          type="number"
                          required
                          min="1"
                          value={tt.quantity}
                          onChange={(e) => handleTicketTypeChange(idx, 'quantity', e.target.value)}
                          placeholder="100"
                          className={`${FIELD_CLASS} font-mono tabular-nums`}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="min-h-[44px] rounded-[var(--radius-md)] border border-[var(--line)] bg-[var(--surface)] px-5 py-2.5 text-sm font-semibold text-[var(--text)] transition-colors hover:bg-[var(--bg)] disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="min-h-[44px] rounded-[var(--radius-md)] bg-[var(--accent)] px-6 py-2.5 text-sm font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              {loading
                ? isEditMode
                  ? 'Saving changes...'
                  : 'Publishing event...'
                : isEditMode
                ? 'Save changes'
                : 'Publish event'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
