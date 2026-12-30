import { CheckCircle2, Download, RefreshCw, Search, X } from 'lucide-react';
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
  const [refreshKey, setRefreshKey] = useState(0);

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
          throw new Error('Your session expired. Sign in again to view attendees.');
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
  }, [isOpen, eventId, token, onAuthExpired, refreshKey]);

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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0C1421]/60 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="roster-modal-title"
    >
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--surface)]">
        <div className="flex items-start justify-between gap-4 p-5 sm:p-6">
          <div className="space-y-1">
            <h2
              id="roster-modal-title"
              className="font-display text-2xl font-bold text-[var(--text)]"
            >
              {eventTitle}
            </h2>
            <p className="text-sm text-[var(--text-muted)]">
              Attendee roster and check-in status
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close attendee roster"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-[var(--radius-md)] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg)] hover:text-[var(--text)]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4 bg-[var(--bg)] px-5 py-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <dl className="flex flex-wrap items-baseline gap-x-6 gap-y-2 text-sm">
              <div>
                <dd className="inline font-mono font-semibold tabular-nums text-[var(--text)]">
                  {counts.total}
                </dd>
                <dt className="ml-1.5 inline text-[var(--text-muted)]">issued</dt>
              </div>
              <div>
                <dd className="inline font-mono font-semibold tabular-nums text-[var(--success)]">
                  {counts.checkedIn}
                </dd>
                <dt className="ml-1.5 inline text-[var(--text-muted)]">checked in</dt>
              </div>
              <div>
                <dd className="inline font-mono font-semibold tabular-nums text-[var(--text)]">
                  {counts.valid}
                </dd>
                <dt className="ml-1.5 inline text-[var(--text-muted)]">awaiting entry</dt>
              </div>
            </dl>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setRefreshKey((value) => value + 1)}
                disabled={loading}
                aria-label="Refresh attendee roster"
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-md)] border border-[var(--line-strong)] bg-[var(--surface)] px-3 py-2 text-sm font-semibold text-[var(--text)] transition-colors hover:bg-[var(--bg)] disabled:opacity-50"
              >
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
              disabled={filtered.length === 0 || loading}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--accent-ink)] transition-colors duration-150 hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Export CSV ({filtered.length})</span>
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search attendees"
                placeholder="Search name, email, ticket number, or tier"
                className="min-h-[44px] w-full rounded-[var(--radius-md)] border border-[var(--line-strong)] bg-[var(--surface)] py-2 pl-9 pr-3 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)]"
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
                  type="button"
                  aria-pressed={statusFilter === tab.id}
                  onClick={() => setStatusFilter(tab.id)}
                  className={`min-h-[40px] rounded-[var(--radius-sm)] px-3 py-1.5 text-sm font-medium transition-colors ${
                    statusFilter === tab.id
                      ? 'bg-[var(--text)] text-white'
                      : 'border border-[var(--line)] bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-auto p-5 sm:p-6">
          {loading ? (
            <p className="py-12 text-center text-sm text-[var(--text-muted)]">
              Loading attendee roster...
            </p>
          ) : error ? (
            <div
              role="alert"
              className="rounded-[var(--radius-md)] bg-[var(--danger-soft)] p-4 text-sm text-[var(--danger)]"
            >
              {error}
            </div>
          ) : filtered.length === 0 ? (
            <div className="space-y-1 py-12 text-center">
              <p className="text-base font-semibold text-[var(--text)]">
                {attendees.length === 0 ? 'No attendees yet' : 'No attendees match your search'}
              </p>
              <p className="text-sm text-[var(--text-muted)]">
                {attendees.length === 0
                  ? 'Issued passes will show up here after guests complete checkout.'
                  : 'Clear the search field or change the status filter.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="border-b border-[var(--line)] text-xs font-semibold text-[var(--text-muted)]">
                  <tr>
                    <th className="py-2.5 pr-3">Attendee</th>
                    <th className="px-3 py-2.5">Pass number</th>
                    <th className="px-3 py-2.5">Tier</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="py-2.5 pl-3 text-right">Checked in</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)]">
                  {filtered.map((a) => (
                    <tr key={a.id} className="hover:bg-[var(--bg)]/60">
                      <td className="py-3 pr-3">
                        <p className="font-semibold text-[var(--text)]">{a.attendee_name}</p>
                        <p className="text-xs text-[var(--text-muted)]">{a.attendee_email}</p>
                      </td>
                      <td className="px-3 py-3 font-mono text-xs text-[var(--text)]">
                        {a.ticket_number}
                      </td>
                      <td className="px-3 py-3 text-[var(--text)]">{a.ticket_type_name}</td>
                      <td className="px-3 py-3">
                        {a.status === 'USED' ? (
                          <span className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--success-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--success)]">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Checked in
                          </span>
                        ) : a.status === 'VALID' ? (
                          <span className="inline-flex rounded-[var(--radius-sm)] bg-[var(--surface-alt)] px-2 py-0.5 text-xs font-semibold text-[var(--text)]">
                            Valid
                          </span>
                        ) : (
                          <span className="inline-flex rounded-[var(--radius-sm)] bg-[var(--danger-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--danger)]">
                            {a.status}
                          </span>
                        )}
                      </td>
                      <td className="py-3 pl-3 text-right font-mono text-xs tabular-nums text-[var(--text-muted)]">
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
