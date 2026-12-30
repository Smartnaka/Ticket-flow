import { Calendar, CheckCircle2, Download, MapPin, QrCode, ShieldAlert, User } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { Ticket } from '../types';

interface TicketCardProps {
  ticket: Ticket;
}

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

  const getStatusBadge = () => {
    switch (ticket.status) {
      case 'VALID':
        return (
          <span className="flex items-center space-x-1 rounded-md border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11px] font-bold text-teal-800">
            <CheckCircle2 className="h-3 w-3" />
            <span>Valid Pass</span>
          </span>
        );
      case 'USED':
        return (
          <span className="rounded-md border border-zinc-200 bg-zinc-100 px-2.5 py-1 text-[11px] font-bold text-zinc-700">
            Checked In
          </span>
        );
      case 'REFUNDED':
        return (
          <span className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-800">
            Refunded
          </span>
        );
      default:
        return (
          <span className="flex items-center space-x-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-800">
            <ShieldAlert className="h-3 w-3" />
            <span>Cancelled</span>
          </span>
        );
    }
  };

  return (
    <>
      <div className="flex flex-col justify-between space-y-4 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm transition hover:border-teal-300">
        {/* Ticket Header */}
        <div className="flex items-start justify-between gap-2 border-b border-zinc-100 p-5">
          <div className="min-w-0 space-y-1">
            <span className="block font-mono text-[11px] font-bold uppercase tracking-wider text-teal-700">
              {ticket.ticket_number}
            </span>
            <h3 className="line-clamp-1 text-lg font-bold text-zinc-950">{ticket.event_title}</h3>
            <span className="inline-block rounded border border-teal-200 bg-teal-50 px-2 py-0.5 text-xs font-semibold text-teal-800">
              {ticket.ticket_type_name}
            </span>
          </div>
          <div className="flex-shrink-0">{getStatusBadge()}</div>
        </div>

        {/* Ticket Body */}
        <div className="space-y-4 p-5 pt-0">
          <div className="grid grid-cols-2 gap-3 rounded-lg border border-zinc-200/80 bg-zinc-50 p-3.5 text-xs text-zinc-700">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center space-x-1.5">
                <User className="h-3.5 w-3.5 flex-shrink-0 text-teal-700" />
                <span className="truncate font-semibold text-zinc-900">{ticket.customer_name}</span>
              </div>
              <span className="block truncate text-[11px] text-zinc-600">{ticket.customer_email}</span>
            </div>

            <div className="min-w-0 space-y-1">
              <div className="flex items-center space-x-1.5">
                <Calendar className="h-3.5 w-3.5 flex-shrink-0 text-teal-700" />
                <span className="truncate tabular-nums">
                  {new Date(ticket.event_date || ticket.created_at).toLocaleDateString()}
                </span>
              </div>
              <div className="flex items-center space-x-1.5">
                <MapPin className="h-3.5 w-3.5 flex-shrink-0 text-zinc-500" />
                <span className="truncate">{ticket.event_venue || 'Main Venue'}</span>
              </div>
            </div>
          </div>

          {/* QR Code Action Box */}
          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={() => setShowQrModal(true)}
              className="flex items-center space-x-2 rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-teal-800"
            >
              <QrCode className="h-4 w-4" />
              <span>Show Entrance QR</span>
            </button>

            <a
              href={ticket.qr_code_data_url}
              download={`${ticket.ticket_number}.png`}
              className="rounded-lg border border-zinc-200 p-2.5 text-zinc-700 transition hover:bg-zinc-100 hover:text-zinc-950"
              title="Download Ticket QR Image"
            >
              <Download className="h-4 w-4" />
            </a>
          </div>
        </div>
      </div>

      {/* QR Code Inspection Modal */}
      {showQrModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/55 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowQrModal(false);
          }}
        >
          <div className="relative w-full max-w-sm space-y-5 rounded-xl border border-zinc-200 bg-white p-6 text-center shadow-lg">
            <button
              type="button"
              onClick={() => setShowQrModal(false)}
              className="absolute right-4 top-4 rounded-md px-2 py-1 text-xs font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950"
            >
              Close ✕
            </button>

            <div className="space-y-1 pt-2">
              <h3 className="text-lg font-bold text-zinc-950">{ticket.event_title}</h3>
              <p className="font-mono text-xs font-semibold text-teal-700">{ticket.ticket_number}</p>
            </div>

            <div className="inline-block rounded-lg border border-zinc-200 bg-white p-4">
              <img
                src={ticket.qr_code_data_url}
                alt="Ticket QR Code"
                className="mx-auto h-56 w-56 object-contain"
              />
            </div>

            <p className="text-xs leading-relaxed text-zinc-600">
              Present this QR code at the event entrance for scanning. Each pass is unique and valid for a single entry.
            </p>
          </div>
        </div>
      )}
    </>
  );
};
