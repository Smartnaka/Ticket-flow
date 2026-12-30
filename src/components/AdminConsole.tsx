import {
  Calendar,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { Event, EventStatus } from '../types';

export type AdminEventRow = Event & {
  ticket_types?: any[];
  sold_count: number;
  reserved_count: number;
  order_count: number;
  revenue_kobo: number;
};

interface AdminConsoleProps {
  activeTab: 'admin-dashboard' | 'admin-events';
  onTabChange: (tab: 'admin-dashboard' | 'admin-events') => void;
  analytics: any | null;
  auditLogs: any[];
  events: AdminEventRow[];
  error: string;
  loading?: boolean;
  updatingEventId: string | null;
  onRefresh: () => void;
  onStatusChange: (eventId: string, nextStatus: EventStatus) => void;
  onDeleteEvent: (eventId: string) => void;
  onInspectAttendees: (event: { id: string; title: string }) => void;
}

const EVENT_STATUS_STYLES: Record<EventStatus, string> = {
  PUBLISHED: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  DRAFT: 'border-slate-200 bg-slate-100 text-slate-700',
  COMPLETED: 'border-sky-200 bg-sky-50 text-sky-800',
  CANCELLED: 'border-rose-200 bg-rose-50 text-rose-800',
};

export const AdminConsole: React.FC<AdminConsoleProps> = ({
  activeTab,
  onTabChange,
  analytics,
  auditLogs,
  events,
  error,
  loading = false,
  updatingEventId,
  onRefresh,
  onStatusChange,
  onDeleteEvent,
  onInspectAttendees,
}) => {
  const [auditSearch, setAuditSearch] = useState('');
  const [eventSearch, setEventSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | EventStatus>('ALL');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filteredLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter(
      (log) =>
        String(log.action || '').toLowerCase().includes(q) ||
        String(log.actor_role || '').toLowerCase().includes(q) ||
        String(log.actor_id || '').toLowerCase().includes(q) ||
        String(log.entity_type || '').toLowerCase().includes(q) ||
        String(log.entity_id || '').toLowerCase().includes(q) ||
        String(log.details_json || '').toLowerCase().includes(q),
    );
  }, [auditLogs, auditSearch]);

  const filteredEvents = useMemo(() => {
    const q = eventSearch.trim().toLowerCase();
    return events.filter((evt) => {
      if (statusFilter !== 'ALL' && evt.status !== statusFilter) return false;
      if (!q) return true;
      return (
        evt.title.toLowerCase().includes(q) ||
        String(evt.organizer_name || '').toLowerCase().includes(q) ||
        evt.city.toLowerCase().includes(q) ||
        evt.venue.toLowerCase().includes(q)
      );
    });
  }, [events, eventSearch, statusFilter]);

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      {/* Header Banner */}
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-amber-400">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <h1 className="text-xl font-bold tracking-tight text-slate-950 sm:text-2xl">
              Platform Admin Console
            </h1>
          </div>
          <p className="text-xs text-slate-600">
            Dedicated oversight workspace — ticket booking is disabled for admin accounts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1">
            <button
              type="button"
              onClick={() => onTabChange('admin-dashboard')}
              className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition ${
                activeTab === 'admin-dashboard'
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-700 hover:bg-white hover:text-slate-950'
              }`}
            >
              Overview &amp; Audit
            </button>
            <button
              type="button"
              onClick={() => onTabChange('admin-events')}
              className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition ${
                activeTab === 'admin-events'
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-700 hover:bg-white hover:text-slate-950'
              }`}
            >
              Events Oversight ({events.length})
            </button>
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            aria-label="Refresh admin console"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 hover:text-slate-950 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-xs font-medium text-rose-800">
          {error}
        </div>
      )}

      {activeTab === 'admin-dashboard' ? (
        <div className="space-y-6">
          {/* Platform Metrics */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="space-y-1.5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                Platform Fee Revenue
              </span>
              <p className="font-mono text-2xl font-extrabold tabular-nums text-slate-950">
                ₦{((analytics?.total_platform_revenue_kobo || 0) / 100).toLocaleString()}
              </p>
            </div>

            <div className="space-y-1.5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                Gross Volume (GMV)
              </span>
              <p className="font-mono text-2xl font-extrabold tabular-nums text-slate-950">
                ₦{((analytics?.total_gross_volume_kobo || 0) / 100).toLocaleString()}
              </p>
            </div>

            <div className="space-y-1.5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                Total Organizers
              </span>
              <p className="font-mono text-2xl font-extrabold tabular-nums text-slate-950">
                {analytics?.total_organizers || 0}
              </p>
            </div>

            <div className="space-y-1.5 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                Webhooks Processed
              </span>
              <p className="font-mono text-2xl font-extrabold tabular-nums text-slate-950">
                {analytics?.webhooks_processed || 0}
              </p>
            </div>
          </div>

          {/* Audit Logs */}
          <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <h2 className="text-base font-bold text-slate-950">Platform Audit Trail</h2>
                <p className="text-xs text-slate-500">
                  Traceable log of sign-ins, event updates, orders, refunds, and webhook deliveries
                </p>
              </div>
              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Filter actions, actors, IDs..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-500 focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            {filteredLogs.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 py-10 text-center text-xs text-slate-500">
                No audit logs match your filter.
              </div>
            ) : (
              <div className="max-h-[420px] overflow-auto rounded-lg border border-slate-200">
                <table className="w-full min-w-[720px] text-left text-xs text-slate-700">
                  <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase text-slate-600">
                    <tr>
                      <th className="p-3">Action</th>
                      <th className="p-3">Actor</th>
                      <th className="p-3">Entity</th>
                      <th className="p-3">Details</th>
                      <th className="p-3 text-right">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    {filteredLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50">
                        <td className="p-3 font-semibold text-slate-900">{log.action}</td>
                        <td className="p-3 text-slate-700">
                          {log.actor_role} ({log.actor_id})
                        </td>
                        <td className="p-3 text-slate-600">
                          {log.entity_type}:{log.entity_id}
                        </td>
                        <td className="max-w-xs truncate p-3 text-slate-500">{log.details_json}</td>
                        <td className="whitespace-nowrap p-3 text-right tabular-nums text-slate-600">
                          {new Date(log.created_at).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* EVENTS OVERSIGHT TAB (Moderation & inspection only — no booking) */
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-base font-bold text-slate-950">All Platform Events</h2>
              <p className="text-xs text-slate-500">
                Moderate publication status, inspect attendee rosters, or remove empty events.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={eventSearch}
                  onChange={(e) => setEventSearch(e.target.value)}
                  placeholder="Search events or organizers..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-500 focus:bg-white focus:outline-none"
                />
              </div>

              <select
                aria-label="Filter events by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'ALL' | EventStatus)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 focus:border-slate-500 focus:bg-white focus:outline-none"
              >
                <option value="ALL">All statuses</option>
                <option value="PUBLISHED">Published</option>
                <option value="DRAFT">Draft</option>
                <option value="COMPLETED">Completed</option>
                <option value="CANCELLED">Cancelled</option>
              </select>
            </div>
          </div>

          {filteredEvents.length === 0 ? (
            <div className="space-y-2 rounded-lg border border-dashed border-slate-200 bg-slate-50 py-12 text-center">
              <Calendar className="mx-auto h-8 w-8 text-slate-400" />
              <p className="text-sm font-semibold text-slate-700">No events match your filter.</p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full min-w-[760px] text-left text-xs text-slate-700">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase text-slate-600">
                  <tr>
                    <th className="p-3">Event &amp; Organizer</th>
                    <th className="p-3">Sales Progress</th>
                    <th className="p-3">Moderation Status</th>
                    <th className="p-3 text-right">Ticket Revenue</th>
                    <th className="p-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredEvents.map((evt) => {
                    const totalCap =
                      evt.ticket_types?.reduce((sum, tt) => sum + tt.quantity_available, 0) ||
                      evt.max_capacity ||
                      0;
                    const pct = totalCap > 0 ? Math.min(100, Math.round((evt.sold_count / totalCap) * 100)) : 0;
                    const canDelete = evt.sold_count === 0 && evt.reserved_count === 0 && evt.order_count === 0;
                    const statusStyle =
                      EVENT_STATUS_STYLES[evt.status] || 'border-slate-200 bg-slate-100 text-slate-700';

                    return (
                      <tr key={evt.id} className="hover:bg-slate-50">
                        <td className="p-3">
                          <p className="font-bold text-slate-950">{evt.title}</p>
                          <p className="text-[11px] text-slate-500">
                            {evt.organizer_name || 'Organizer'} · {new Date(evt.start_date).toLocaleDateString()} ·{' '}
                            {evt.city}
                          </p>
                        </td>
                        <td className="p-3">
                          <div className="w-40 space-y-1">
                            <div className="flex justify-between font-mono text-[11px] tabular-nums">
                              <span className="font-semibold text-slate-900">
                                {evt.sold_count} / {totalCap}
                              </span>
                              <span className="text-slate-500">{pct}%</span>
                            </div>
                            <div className="h-1.5 overflow-hidden rounded-full bg-slate-200">
                              <div
                                className="h-full rounded-full bg-slate-800 transition-all"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        </td>
                        <td className="p-3">
                          <select
                            aria-label={`Moderation status for ${evt.title}`}
                            value={evt.status}
                            disabled={updatingEventId === evt.id}
                            onChange={(e) => onStatusChange(evt.id, e.target.value as EventStatus)}
                            className={`rounded-md border px-2.5 py-1 text-[11px] font-bold focus:outline-none ${statusStyle}`}
                          >
                            <option value="PUBLISHED">Published</option>
                            <option value="DRAFT">Draft</option>
                            <option value="COMPLETED">Completed</option>
                            <option value="CANCELLED">Cancelled</option>
                          </select>
                        </td>
                        <td className="p-3 text-right font-mono font-bold tabular-nums text-slate-900">
                          ₦{(evt.revenue_kobo / 100).toLocaleString()}
                        </td>
                        <td className="p-3">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => onInspectAttendees({ id: evt.id, title: evt.title })}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              <Users className="h-3.5 w-3.5" />
                              <span>Attendees</span>
                            </button>

                            {confirmDeleteId === evt.id ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onDeleteEvent(evt.id);
                                    setConfirmDeleteId(null);
                                  }}
                                  disabled={updatingEventId === evt.id}
                                  className="rounded-md bg-rose-700 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-rose-800 disabled:opacity-50"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="rounded-md border border-slate-200 px-2 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                                >
                                  No
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(evt.id)}
                                disabled={!canDelete || updatingEventId === evt.id}
                                title={
                                  canDelete
                                    ? 'Delete empty event'
                                    : 'Events with sold tickets or orders cannot be deleted — change status instead.'
                                }
                                className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-35"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
