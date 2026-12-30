import { Calendar, MapPin, Ticket } from 'lucide-react';
import React, { useState } from 'react';
import { Event } from '../types';

interface EventCardProps {
  event: Event & { ticket_types?: any[] };
  onClick: (slug: string) => void;
}

const FALLBACK_EVENT_IMAGE =
  'https://images.unsplash.com/photo-1540575467063-178a50c2df87?auto=format&fit=crop&w=1200&q=80';

export const EventCard: React.FC<EventCardProps> = ({ event, onClick }) => {
  const [imgFailed, setImgFailed] = useState(false);

  const minPriceKobo =
    event.ticket_types && event.ticket_types.length > 0
      ? Math.min(...event.ticket_types.map((tt) => tt.price_kobo))
      : 0;

  const formattedPrice = minPriceKobo === 0 ? 'Free' : `₦${(minPriceKobo / 100).toLocaleString()}`;

  const eventDate = new Date(event.start_date).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  return (
    <div
      onClick={() => onClick(event.slug)}
      className="group flex cursor-pointer flex-col overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-teal-300 hover:shadow-md"
    >
      {/* Cover Image Banner */}
      <div className="relative h-48 w-full overflow-hidden bg-zinc-100">
        {imgFailed || !event.cover_image ? (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-teal-700 to-teal-900 px-6 text-center text-white">
            <span className="line-clamp-2 text-sm font-semibold">{event.title}</span>
          </div>
        ) : (
          <img
            src={event.cover_image || FALLBACK_EVENT_IMAGE}
            alt={event.title}
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
          />
        )}

        {/* Category Badge */}
        <span className="absolute left-3 top-3 rounded-md border border-teal-100 bg-white/95 px-2.5 py-1 text-[11px] font-semibold text-teal-800 shadow-sm">
          {event.category}
        </span>

        {/* Price Tag */}
        <div className="absolute bottom-3 right-3 rounded-md border border-teal-800 bg-teal-700 px-3 py-1 text-sm font-bold tabular-nums text-white shadow-sm">
          {formattedPrice}
        </div>
      </div>

      {/* Content */}
      <div className="flex flex-1 flex-col justify-between space-y-4 p-5">
        <div className="space-y-1.5">
          <h3 className="line-clamp-1 text-lg font-bold text-zinc-950 transition-colors group-hover:text-teal-700">
            {event.title}
          </h3>
          <p className="line-clamp-2 text-xs leading-relaxed text-zinc-600">{event.description}</p>
        </div>

        {/* Metadata Details */}
        <div className="space-y-2 border-t border-zinc-100 pt-3 text-xs text-zinc-700">
          <div className="flex items-center space-x-2">
            <Calendar className="h-3.5 w-3.5 flex-shrink-0 text-teal-700" />
            <span>{eventDate}</span>
          </div>

          <div className="flex items-center space-x-2">
            <MapPin className="h-3.5 w-3.5 flex-shrink-0 text-zinc-500" />
            <span className="truncate">
              {event.venue}, {event.city}
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between pt-1">
          <span className="truncate pr-2 text-[11px] font-medium text-zinc-600">By {event.organizer_name}</span>
          <span className="flex flex-shrink-0 items-center space-x-1 text-xs font-semibold text-teal-700 transition-transform group-hover:translate-x-0.5">
            <span>Get Tickets</span>
            <Ticket className="h-3.5 w-3.5" />
          </span>
        </div>
      </div>
    </div>
  );
};
