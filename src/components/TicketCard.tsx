import { Download, QrCode, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { Ticket } from '../types';

interface TicketCardProps {
  ticket: Ticket;
}

const STATUS_META: Record<string, { label: string; className: string }> = {
  VALID: {
    label: 'Valid pass',
    className: 'bg-[var(--success-soft)] text-[var(--success)]',
  },
  USED: {
    label: 'Checked in',
    className: 'bg-[var(--surface-alt)] text-[var(--text-muted)]',
  },
  REFUNDED: {
    label: 'Refunded',
    className: 'bg-[var(--info-soft)] text-[var(--info)]',
  },
};

export const TicketCard: React.FC<TicketCardProps> = ({ ticket }) => {
  const [showQrModal, setShowQrModal] = useState(false);

  useEffect(() => {
    if (!showQrModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowQrModal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showQrModal]);

  const statusMeta = STATUS_META[ticket.status] || {
    label: 'Cancelled',
    className: 'bg-[var(--danger-soft)] text-[var(--danger)]',
  };

  const formattedDate = new Date(ticket.event_date || ticket.created_at).toLocaleDateString('en-NG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  return (
    <>
      <article className="flex flex-col justify-between overflow-hidden rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)]">
        {/* Main ticket body */}
        <div className="space-y-4 p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <p className="font-mono text-xs font-medium tabular-nums text-[var(--text-muted)]">
                {ticket.ticket_number}
              </p>
              <h3 className="font-display text-xl font-bold leading-snug text-[var(--text)]">
                {ticket.event_title}
              </h3>
              <p className="text-sm font-medium text-[var(--accent)]">{ticket.ticket_type_name}</p>
            </div>
            <span
              className={`shrink-0 rounded-[var(--radius-sm)] px-2.5 py-1 text-xs font-semibold ${statusMeta.className}`}
            >
              {statusMeta.label}
            </span>
          </div>

          <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 pt-1 text-sm">
            <div className="min-w-0">
              <dt className="text-xs text-[var(--text-muted)]">Holder</dt>
              <dd className="truncate font-medium text-[var(--text)]">{ticket.customer_name}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-[var(--text-muted)]">Date</dt>
              <dd className="truncate font-medium tabular-nums text-[var(--text)]">{formattedDate}</dd>
            </div>
            <div className="col-span-2 min-w-0">
              <dt className="text-xs text-[var(--text-muted)]">Venue</dt>
              <dd className="truncate text-[var(--text)]">{ticket.event_venue || 'Main venue'}</dd>
            </div>
          </dl>
        </div>

        {/* Perforated tear-off action stub */}
        <div className="ticket-perforation flex items-center justify-between gap-3 bg-[var(--bg)]/50 px-5 py-3.5">
          <button
            type="button"
            onClick={() => setShowQrModal(true)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-md)] bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-ink)] transition-colors duration-150 hover:bg-[var(--accent-hover)]"
          >
            <QrCode className="h-4 w-4" aria-hidden="true" />
            <span>Show entrance QR</span>
          </button>

          <a
            href={ticket.qr_code_data_url}
            download={`${ticket.ticket_number}.png`}
            aria-label={`Download QR image for ${ticket.ticket_number}`}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-md)] border border-[var(--line)] bg-[var(--surface)] text-[var(--text)] transition-colors duration-150 hover:border-[var(--line-strong)] hover:bg-[var(--surface-alt)]"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
          </a>
        </div>
      </article>

      {/* Entrance QR inspection modal */}
      {showQrModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0C1421]/65 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowQrModal(false);
          }}
          role="dialog"
          aria-modal="true"
          aria-label={`Entrance QR code for ${ticket.event_title}`}
        >
          <div className="relative w-full max-w-sm space-y-5 rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)] p-6 text-center">
            <button
              type="button"
              onClick={() => setShowQrModal(false)}
              aria-label="Close QR dialog"
              className="absolute right-3 top-3 flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-md)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg)] hover:text-[var(--text)]"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>

            <div className="space-y-1 pr-8 pt-1 text-left">
              <h3 className="font-display text-xl font-bold text-[var(--text)]">{ticket.event_title}</h3>
              <p className="font-mono text-xs font-medium text-[var(--accent)]">{ticket.ticket_number}</p>
            </div>

            <div className="inline-block rounded-[var(--radius-md)] border border-[var(--line)] bg-white p-4">
              <img
                src={ticket.qr_code_data_url}
                alt={`QR pass ${ticket.ticket_number}`}
                className="mx-auto h-56 w-56 object-contain"
              />
            </div>

            <p className="text-sm leading-relaxed text-[var(--text-muted)]">
              Show this code at the entrance for scanning. Each pass admits one guest.
            </p>
          </div>
        </div>
      )}
    </>
  );
};
