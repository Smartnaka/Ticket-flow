import { Download, Search, X } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { exportAttendeesToCsv, fetchEventAttendees } from '../services/firestoreService';
import { FsEvent, FsTicket } from '../types/firestore';

interface AttendeeListModalProps {
  event: FsEvent | null;
  organizerUid: string;
  isAdmin: boolean;
  onClose: () => void;
}

export const AttendeeListModal: React.FC<AttendeeListModalProps> = ({
  event,
  organizerUid,
  isAdmin,
  onClose,
}) => {
  const [attendees, setAttendees] = useState<FsTicket[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'VALID' | 'USED'>('ALL');

  useEffect(() => {
    if (!event) return;
    let active = true;
    setLoading(true);
    fetchEventAttendees(event.id, organizerUid, isAdmin)
      .then((rows) => {
        if (active) setAttendees(rows);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [event, organizerUid, isAdmin]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return attendees.filter((a) => {
      const matchStatus = statusFilter === 'ALL' || a.status === statusFilter;
      const matchSearch =
        !q ||
        a.customerName.toLowerCase().includes(q) ||
        a.customerEmail.toLowerCase().includes(q) ||
        a.ticketNumber.toLowerCase().includes(q) ||
        a.ticketTypeName.toLowerCase().includes(q);
      return matchStatus && matchSearch;
    });
  }, [attendees, search, statusFilter]);

  if (!event) return null;

  const checkedInCount = attendees.filter((a) => a.status === 'USED').length;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xl w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden">
        <div className="px-6 sm:px-7 py-5 border-b border-slate-200 flex items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-xl font-bold text-[#0F172A]">Attendees</h2>
            <p className="text-xs text-[#64748B] tabular-nums">
              {event.title} · {attendees.length} tickets issued · {checkedInCount} checked in
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              onClick={() => exportAttendeesToCsv(event.title, filtered)}
              disabled={filtered.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#059669] hover:bg-[#047857] text-white rounded-lg disabled:opacity-40 transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
            <button
              onClick={onClose}
              className="text-[#64748B] hover:text-[#0F172A] cursor-pointer"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="px-6 sm:px-7 py-4 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-2.5" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, email, or ticket number..."
              className="w-full bg-white border border-slate-300 rounded-lg pl-9 pr-3 py-2 text-sm text-[#0F172A] focus:outline-none focus:border-[#1D4ED8]"
            />
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            {(['ALL', 'VALID', 'USED'] as const).map((st) => (
              <button
                key={st}
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  statusFilter === st
                    ? 'bg-white text-[#0F172A] shadow-sm'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {st === 'ALL' ? 'All' : st === 'VALID' ? 'Not Checked In' : 'Checked In'}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-6 sm:px-7 py-4">
          {loading ? (
            <p className="py-12 text-center text-sm text-[#64748B]">Loading attendees...</p>
          ) : filtered.length === 0 ? (
            <p className="py-12 text-center text-sm text-[#64748B]">
              {attendees.length === 0 ? 'No tickets issued yet.' : 'No attendees match your search.'}
            </p>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-[#64748B]">
                  <th className="py-2.5 pr-4 font-semibold">Ticket #</th>
                  <th className="py-2.5 pr-4 font-semibold">Attendee</th>
                  <th className="py-2.5 pr-4 font-semibold">Ticket Type</th>
                  <th className="py-2.5 pr-4 font-semibold">Status</th>
                  <th className="py-2.5 font-semibold text-right">Check-In Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((t) => (
                  <tr key={t.id}>
                    <td className="py-3 pr-4 font-mono text-xs text-[#64748B] whitespace-nowrap">
                      {t.ticketNumber}
                    </td>
                    <td className="py-3 pr-4">
                      <div className="font-medium text-[#0F172A]">{t.customerName}</div>
                      <div className="text-xs text-[#64748B]">{t.customerEmail}</div>
                    </td>
                    <td className="py-3 pr-4 text-xs text-[#334155]">{t.ticketTypeName}</td>
                    <td className="py-3 pr-4 text-xs font-medium">
                      <span
                        className={
                          t.status === 'VALID'
                            ? 'text-[#059669]'
                            : t.status === 'USED'
                            ? 'text-[#475569]'
                            : 'text-[#DC2626]'
                        }
                      >
                        {t.status === 'VALID'
                          ? 'Valid'
                          : t.status === 'USED'
                          ? 'Checked in'
                          : t.status}
                      </span>
                    </td>
                    <td className="py-3 text-right font-mono text-xs text-[#64748B] tabular-nums whitespace-nowrap">
                      {t.scannedAt
                        ? new Date(t.scannedAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
