import { CheckCircle2, Download, Search, Users, X } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { buildCsvContent, sanitizeFilename } from '../utils/csv';

export interface AttendeeRecord {
  id: string;
  order_id: string;
  ticket_number: string;
  ticket_type_name: string;
  attendee_name: string;
  attendee_email: string;
  status: string;
  order_status: string;
  checked_in_at: string | null;
  created_at: string;
}

interface AttendeeRosterModalProps {
  isOpen: boolean;
  onClose: () => void;
  eventId: string | null;
  eventTitle: string;
  token: string | null;
  onAuthExpired?: () => void;
}

type StatusFilter = 'ALL' | 'VALID' | 'USED' | 'OTHER';

export const AttendeeRosterModal: React.FC<AttendeeRosterModalProps> = ({
  isOpen,
  onClose,
  eventId,
  eventTitle,
  token,
  onAuthExpired,
}) => {
  const [attendees, setAttendees] = useState<AttendeeRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen || !eventId || !token) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    setQuery('');
    setStatusFilter('ALL');

    fetch(`/api/events/${encodeURIComponent(eventId)}/attendees`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (res) => {
        if (res.status === 401) {
          onAuthExpired?.();
          throw new Error('Your session expired. Please sign in again.');
        }
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(data?.error || 'Could not load attendee list.');
        }
        return Array.isArray(data) ? data : [];
      })
      .then((rows) => {
        if (!cancelled) setAttendees(rows);
      })
      .catch((err: any) => {
        if (!cancelled) setError(err.message || 'Could not load attendee list.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, eventId, token, onAuthExpired]);

  const counts = useMemo(() => {
    return attendees.reduce(
      (acc, a) => {
        acc.total += 1;
        if (a.status === 'USED') acc.checkedIn += 1;
        else if (a.status === 'VALID') acc.valid += 1;
        else acc.other += 1;
        return acc;
      },
      { total: 0, valid: 0, checkedIn: 0, other: 0 }
    );
  }, [attendees]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return attendees.filter((a) => {
      if (statusFilter === 'VALID' && a.status !== 'VALID') return false;
      if (statusFilter === 'USED' && a.status !== 'USED') return false;
      if (statusFilter === 'OTHER' && (a.status === 'VALID' || a.status === 'USED')) return false;
      if (!q) return true;
      return (
        a.attendee_name.toLowerCase().includes(q) ||
        a.attendee_email.toLowerCase().includes(q) ||
        a.ticket_number.toLowerCase().includes(q) ||
        a.ticket_type_name.toLowerCase().includes(q)
      );
    });
  }, [attendees, query, statusFilter]);

  const handleExportCsv = () => {
    const csv = buildCsvContent(
      [
        'Ticket Number',
        'Attendee Name',
        'Email',
        'Ticket Tier',
        'Ticket Status',
        'Order ID',
        'Order Status',
        'Checked In At',
        'Issued At',
      ],
      filtered.map((a) => [
        a.ticket_number,
        a.attendee_name,
        a.attendee_email,
        a.ticket_type_name,
        a.status,
        a.order_id,
        a.order_status,
        a.checked_in_at || '',
        a.created_at,
      ])
    );

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${sanitizeFilename(eventTitle)}-attendees.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  if (!isOpen || !eventId) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col rounded-xl border border-zinc-200 bg-white shadow-lg">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-zinc-200 p-5 sm:p-6">
          <div className="space-y-1 pr-4">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-teal-700">
              <Users className="h-4 w-4" />
              <span>Attendee Roster</span>
            </div>
            <h2 className="text-xl font-bold text-zinc-950">{eventTitle}</h2>
          </div>
          <button
            onClick={onClose}
            aria-label="Close attendee roster"
            className="rounded-lg p-1.5 text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-950"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Summary & Controls */}
        <div className="space-y-4 border-b border-zinc-100 bg-zinc-50/70 px-5 py-4 sm:px-6">
          <div className="grid grid-cols-3 gap-3 text-center sm:flex sm:items-center sm:justify-between sm:text-left">
            <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-sm sm:justify-start">
              <div>
                <span className="font-mono font-bold tabular-nums text-zinc-950">{counts.total}</span>
                <span className="ml-1.5 text-xs text-zinc-600">Total Issued</span>
              </div>
              <div>
                <span className="font-mono font-bold tabular-nums text-teal-700">{counts.checkedIn}</span>
                <span className="ml-1.5 text-xs text-zinc-600">Checked In</span>
              </div>
              <div>
                <span className="font-mono font-bold tabular-nums text-zinc-700">{counts.valid}</span>
                <span className="ml-1.5 text-xs text-zinc-600">Awaiting Entry</span>
              </div>
            </div>

            <button
              onClick={handleExportCsv}
              disabled={filtered.length === 0 || loading}
              className="col-span-3 inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-teal-800 disabled:opacity-50 sm:col-span-1"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV ({filtered.length})</span>
            </button>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search name, email, ticket number, or tier..."
                className="w-full rounded-lg border border-zinc-200 bg-white py-2 pl-9 pr-3 text-sm text-zinc-950 placeholder:text-zinc-500 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'ALL', label: 'All' },
                  { id: 'VALID', label: 'Valid' },
                  { id: 'USED', label: 'Checked in' },
                  { id: 'OTHER', label: 'Other' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setStatusFilter(tab.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                    statusFilter === tab.id
                      ? 'bg-teal-700 text-white'
                      : 'border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-auto p-5 sm:p-6">
          {loading ? (
            <p className="py-12 text-center text-sm text-zinc-600">Loading attendee roster...</p>
          ) : error ? (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</div>
          ) : filtered.length === 0 ? (
            <div className="py-12 text-center space-y-1">
              <p className="text-sm font-semibold text-zinc-900">
                {attendees.length === 0 ? 'No attendees yet' : 'No attendees match your search'}
              </p>
              <p className="text-xs text-zinc-600">
                {attendees.length === 0
                  ? 'Once customers complete checkout, their passes will appear here.'
                  : 'Try clearing the search query or switching status filter.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead className="border-b border-zinc-200 text-[11px] font-semibold uppercase tracking-wide text-zinc-600">
                  <tr>
                    <th className="py-2.5 pr-3">Attendee</th>
                    <th className="py-2.5 px-3">Ticket #</th>
                    <th className="py-2.5 px-3">Tier</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 pl-3 text-right">Checked In</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {filtered.map((a) => (
                    <tr key={a.id} className="hover:bg-zinc-50">
                      <td className="py-3 pr-3">
                        <p className="font-semibold text-zinc-950">{a.attendee_name}</p>
                        <p className="text-[11px] text-zinc-600">{a.attendee_email}</p>
                      </td>
                      <td className="py-3 px-3 font-mono text-[11px] text-zinc-700">{a.ticket_number}</td>
                      <td className="py-3 px-3 text-zinc-700">{a.ticket_type_name}</td>
                      <td className="py-3 px-3">
                        {a.status === 'USED' ? (
                          <span className="inline-flex items-center gap-1 rounded-md border border-teal-200 bg-teal-50 px-2 py-0.5 font-semibold text-teal-800">
                            <CheckCircle2 className="h-3 w-3" />
                            Checked In
                          </span>
                        ) : a.status === 'VALID' ? (
                          <span className="inline-flex rounded-md border border-zinc-200 bg-zinc-50 px-2 py-0.5 font-semibold text-zinc-700">
                            Valid
                          </span>
                        ) : (
                          <span className="inline-flex rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 font-semibold text-rose-800">
                            {a.status}
                          </span>
                        )}
                      </td>
                      <td className="py-3 pl-3 text-right font-mono tabular-nums text-[11px] text-zinc-600">
                        {a.checked_in_at ? new Date(a.checked_in_at).toLocaleString() : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
