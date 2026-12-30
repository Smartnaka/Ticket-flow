import { ArrowUpRight } from 'lucide-react';
import React, { useState } from 'react';
import { Event } from '../types';
import { resolveEventCover } from '../utils/eventMedia';

interface EventCardProps {
  event: Event & { ticket_types?: any[] };
  onClick: (slug: string) => void;
  featured?: boolean;
}

export const EventCard: React.FC<EventCardProps> = ({ event, onClick, featured = false }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const coverSrc = resolveEventCover(event);

  const minPriceKobo =
    event.ticket_types && event.ticket_types.length > 0
      ? Math.min(...event.ticket_types.map((tt) => tt.price_kobo))
      : 0;

  const formattedPrice =
    minPriceKobo === 0 ? 'Free entry' : `From ₦${(minPriceKobo / 100).toLocaleString()}`;

  const eventDate = new Date(event.start_date).toLocaleDateString('en-NG', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  if (featured) {
    return (
      <article className="group overflow-hidden rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)] transition-colors duration-200 hover:border-[var(--line-strong)]">
        <button
          type="button"
          onClick={() => onClick(event.slug)}
          className="flex w-full flex-col text-left"
        >
          <div className="relative aspect-[16/10] w-full overflow-hidden bg-[var(--text)]">
            {imgFailed || !coverSrc ? (
              <div className="flex h-full w-full flex-col justify-between bg-[var(--accent)] p-6 text-[var(--accent-ink)]">
                <span className="text-sm font-medium opacity-90">{event.category}</span>
                <span className="font-display text-2xl font-bold leading-tight">{event.title}</span>
              </div>
            ) : (
              <img
                src={coverSrc}
                alt={event.title}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.02]"
              />
            )}
          </div>

          <div className="space-y-4 p-6">
            <div className="flex items-baseline justify-between gap-4">
              <span className="text-sm font-medium text-[var(--text-muted)]">{event.category}</span>
              <span className="font-mono text-sm font-semibold tabular-nums text-[var(--text)]">
                {formattedPrice}
              </span>
            </div>

            <div className="space-y-1.5">
              <h2 className="font-display text-2xl font-bold leading-snug tracking-tight text-[var(--text)] transition-colors group-hover:text-[var(--accent)]">
                {event.title}
              </h2>
              <p className="line-clamp-2 text-sm leading-relaxed text-[var(--text-muted)]">
                {event.description}
              </p>
            </div>

            <div className="flex flex-wrap items-end justify-between gap-3 pt-1">
              <div className="space-y-0.5 text-sm text-[var(--text)]">
                <p className="tabular-nums font-medium">{eventDate}</p>
                <p className="text-[var(--text-muted)]">
                  {event.venue}, {event.city}
                </p>
              </div>
              <span className="inline-flex items-center gap-1 text-sm font-semibold text-[var(--accent)] transition-transform duration-150 group-hover:translate-x-0.5">
                Select tickets
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
          </div>
        </button>
      </article>
    );
  }

  return (
    <article className="group flex flex-col overflow-hidden rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)] transition-colors duration-200 hover:border-[var(--line-strong)]">
      <button
        type="button"
        onClick={() => onClick(event.slug)}
        className="flex h-full w-full flex-col text-left"
      >
        <div className="aspect-[16/10] w-full overflow-hidden bg-[var(--text)]">
          {imgFailed || !coverSrc ? (
            <div className="flex h-full w-full flex-col justify-between bg-[var(--text)] p-5 text-white">
              <span className="text-xs font-medium opacity-80">{event.category}</span>
              <span className="font-display text-xl font-bold leading-tight">{event.title}</span>
            </div>
          ) : (
            <img
              src={coverSrc}
              alt={event.title}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.02]"
            />
          )}
        </div>

        <div className="flex flex-1 flex-col justify-between gap-4 p-5">
          <div className="space-y-2">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-sm text-[var(--text-muted)]">{event.category}</span>
              <span className="font-mono text-sm font-semibold tabular-nums text-[var(--text)]">
                {formattedPrice}
              </span>
            </div>
            <h3 className="font-display text-xl font-bold leading-snug tracking-tight text-[var(--text)] transition-colors group-hover:text-[var(--accent)]">
              {event.title}
            </h3>
            <p className="line-clamp-2 text-sm leading-relaxed text-[var(--text-muted)]">
              {event.description}
            </p>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3 pt-2">
            <div className="min-w-0 space-y-0.5 text-sm">
              <p className="font-medium tabular-nums text-[var(--text)]">{eventDate}</p>
              <p className="truncate text-[var(--text-muted)]">
                {event.venue}, {event.city}
              </p>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-[var(--accent)] transition-transform duration-150 group-hover:translate-x-0.5">
              Tickets
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>
        </div>
      </button>
    </article>
  );
};
