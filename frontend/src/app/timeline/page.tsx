'use client';

import { useCallback, useMemo, useState } from 'react';
import { Card, CardSection } from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import MetricCard from '@/components/ui/MetricCard';
import StatusBadge from '@/components/ui/StatusBadge';
import { usePolling } from '@/hooks/usePolling';
import api from '@/lib/api';
import { AuditEvent, Release, EventsListParams, Severity } from '@/types';
import { formatTime, formatDate } from '@/lib/utils';

const EVENT_TYPES = [
  'ALL',
  'WORK_ACCEPTED',
  'WORK_STARTED',
  'WORK_COMPLETED',
  'WORK_FAILED',
  'RETRY_SCHEDULED',
  'WORK_DEAD',
  'WORK_DUPLICATE_DETECTED',
  'WORKER_STARTED',
  'WORKER_READY',
  'WORKER_DEGRADED',
  'WORKER_FAILED',
  'WORKER_RESTARTED',
  'WORKER_QUARANTINED',
  'WORKER_STOPPED',
  'RELEASE_CREATED',
  'RELEASE_DEPLOYED',
  'ROLLBACK_STARTED',
  'ROLLBACK_COMPLETED',
  'RELEASE_FAILED',
  'FAILURE_INJECTED',
  'FAILURE_RESOLVED',
  'DEPENDENCY_BROKEN',
  'DEPENDENCY_RESTORED',
  'DATA_DISAGREEMENT',
  'CACHE_STALE',
  'INCIDENT_DETECTED',
  'INCIDENT_RESOLVED',
  'RECOVERY_STARTED',
  'RECOVERY_STOPPED',
  'BACKLOG_GROWTH_ALERT',
  'SYSTEM_STARTED',
  'SYSTEM_RECOVERED',
];

const SEVERITIES = ['ALL', 'DEBUG', 'INFO', 'WARN', 'ERROR', 'CRITICAL'];
const ENTITY_TYPES = ['ALL', 'WORK', 'WORKER', 'RELEASE', 'INCIDENT', 'FAILURE', 'CACHE', 'DEPENDENCY', 'SYSTEM'];
const TIME_RANGES = [
  { label: 'Last 5m', ms: 5 * 60 * 1000 },
  { label: 'Last 1h', ms: 60 * 60 * 1000 },
  { label: 'Last 24h', ms: 24 * 60 * 60 * 1000 },
  { label: 'All', ms: 0 },
];

function parseDetails(details: string | unknown | null): string {
  if (details === null || details === undefined) return '';
  if (typeof details === 'string') {
    try {
      const parsed = JSON.parse(details);
      return typeof parsed === 'object' && parsed !== null ? JSON.stringify(parsed, null, 2) : details;
    } catch {
      return details;
    }
  }
  try {
    return JSON.stringify(details, null, 2);
  } catch {
    return String(details);
  }
}

function truncateText(text: string, maxLen: number = 120): string {
  if (!text) return '';
  if (text.length <= maxLen) return text;
  return text.slice(0, maxLen) + '...';
}

export default function TimelinePage() {
  const [filters, setFilters] = useState<EventsListParams>({});
  const [appliedFilters, setAppliedFilters] = useState<EventsListParams>({});
  const [timeRange, setTimeRange] = useState<string>('Last 24h');
  const [selectedEvent, setSelectedEvent] = useState<AuditEvent | null>(null);
  const [expandedDetails, setExpandedDetails] = useState<Record<number, boolean>>({});

  const releasesPoll = usePolling(() => api.releases.list(), 10000);

  const eventsFetchFn = useCallback(() => {
    const params: EventsListParams = { ...appliedFilters, limit: 500 };
    const range = TIME_RANGES.find((r) => r.label === timeRange);
    if (range && range.ms > 0) {
      params.since = Date.now() - range.ms;
    }
    return api.events.list(params);
  }, [appliedFilters, timeRange]);

  const eventsPoll = usePolling(eventsFetchFn, 5000);

  const events = eventsPoll.data?.events || [];

  const stats = useMemo(() => {
    const total = events.length;
    const criticalError = events.filter((e) => e.severity === 'CRITICAL' || e.severity === 'ERROR').length;
    const warnings = events.filter((e) => e.severity === 'WARN').length;
    const infoDebug = events.filter((e) => e.severity === 'INFO' || e.severity === 'DEBUG').length;
    const uniquePairs = new Set(events.map((e) => `${e.entity_type}:${e.entity_id}`));
    return { total, criticalError, warnings, infoDebug, uniqueEntities: uniquePairs.size };
  }, [events]);

  const releaseVersions = useMemo(() => {
    const items = releasesPoll.data?.items || [];
    return ['ALL', ...items.map((r: Release) => r.version)];
  }, [releasesPoll.data]);

  const applyFilters = useCallback(() => {
    setAppliedFilters({ ...filters });
  }, [filters]);

  const clearFilters = useCallback(() => {
    setFilters({});
    setAppliedFilters({});
    setTimeRange('Last 24h');
  }, []);

  const toggleDetails = useCallback((id: number) => {
    setExpandedDetails((prev) => ({ ...prev, [id]: !prev[id] }));
  }, []);

  const inputClass =
    'w-full h-9 px-3 rounded-md border border-nexus-border bg-nexus-bg text-sm text-nexus-text focus:outline-none focus:ring-2 focus:ring-nexus-accent/40 focus:border-nexus-accent';
  const labelClass = 'block text-xs font-medium uppercase tracking-wider text-nexus-muted mb-1.5';

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Timeline / Audit Log</h1>
          <p className="text-sm text-nexus-muted mt-1">All system events with real-time polling and filtering</p>
        </div>
      </div>

      <Card>
        <CardSection title="Filters">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            <div>
              <label className={labelClass}>Event Type</label>
              <select
                className={inputClass}
                value={filters.event_type || 'ALL'}
                onChange={(e) =>
                  setFilters((prev) => ({
                    ...prev,
                    event_type: e.target.value === 'ALL' ? undefined : e.target.value,
                  }))
                }
              >
                {EVENT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className={labelClass}>Severity</label>
              <select
                className={inputClass}
                value={filters.severity || 'ALL'}
                onChange={(e) =>
                  setFilters((prev) => ({
                    ...prev,
                    severity: e.target.value === 'ALL' ? undefined : (e.target.value as Severity),
                  }))
                }
              >
                {SEVERITIES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className={labelClass}>Entity Type</label>
              <select
                className={inputClass}
                value={filters.entity_type || 'ALL'}
                onChange={(e) =>
                  setFilters((prev) => ({
                    ...prev,
                    entity_type: e.target.value === 'ALL' ? undefined : e.target.value,
                  }))
                }
              >
                {ENTITY_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className={labelClass}>Entity ID</label>
              <input
                type="text"
                className={inputClass}
                placeholder="work_id / worker_id / etc..."
                value={filters.entity_id || ''}
                onChange={(e) =>
                  setFilters((prev) => ({
                    ...prev,
                    entity_id: e.target.value || undefined,
                  }))
                }
              />
            </div>

            <div>
              <label className={labelClass}>Release</label>
              <select
                className={inputClass}
                value={filters.release_id || 'ALL'}
                onChange={(e) =>
                  setFilters((prev) => ({
                    ...prev,
                    release_id: e.target.value === 'ALL' ? undefined : e.target.value,
                  }))
                }
              >
                {releaseVersions.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-2 xl:col-span-3">
              <label className={labelClass}>Time Range</label>
              <div className="flex flex-wrap gap-2">
                {TIME_RANGES.map((r) => (
                  <Button
                    key={r.label}
                    size="sm"
                    variant={timeRange === r.label ? 'primary' : 'secondary'}
                    onClick={() => setTimeRange(r.label)}
                  >
                    {r.label}
                  </Button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex gap-3 mt-5 pt-4 border-t border-nexus-border">
            <Button variant="primary" onClick={applyFilters}>
              APPLY FILTERS
            </Button>
            <Button variant="secondary" onClick={clearFilters}>
              CLEAR
            </Button>
          </div>
        </CardSection>
      </Card>

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
        <MetricCard
          label="Total Events"
          value={stats.total}
          status="neutral"
        />
        <MetricCard
          label="Critical / Error"
          value={stats.criticalError}
          status={stats.criticalError > 0 ? 'bad' : 'neutral'}
        />
        <MetricCard
          label="Warnings"
          value={stats.warnings}
          status="neutral"
        />
        <MetricCard
          label="Info / Debug"
          value={stats.infoDebug}
          status="neutral"
        />
        <MetricCard
          label="Unique Entities"
          value={stats.uniqueEntities}
          status="neutral"
        />
      </div>

      <Card title="Event Timeline" subtitle="Latest events appear at top; click any event for full details">
        <div className="relative">
          {eventsPoll.loading && events.length === 0 ? (
            <div className="py-12 text-center text-nexus-muted">Loading events...</div>
          ) : events.length === 0 ? (
            <div className="py-12 text-center text-nexus-muted">No events match the current filters.</div>
          ) : (
            <div className="space-y-0">
              {events.map((event, idx) => {
                const detailsParsed = parseDetails(event.details);
                const reasonText = event.reason || (detailsParsed.split('\n')[0] || '');
                const isExpanded = expandedDetails[event.id];

                return (
                  <div
                    key={event.id}
                    className={`relative pl-8 py-4 border-b border-nexus-border last:border-b-0 cursor-pointer transition-colors hover:bg-nexus-border/20 ${
                      idx % 2 === 1 ? 'bg-nexus-border/5' : ''
                    }`}
                    onClick={() => setSelectedEvent(event)}
                  >
                    <div
                      className="absolute left-2.5 top-5 h-3 w-3 rounded-full border-2 border-nexus-bg"
                      style={{
                        backgroundColor:
                          event.severity === 'CRITICAL' || event.severity === 'ERROR'
                            ? '#ef4444'
                            : event.severity === 'WARN'
                            ? '#f59e0b'
                            : event.severity === 'INFO'
                            ? '#3b82f6'
                            : '#6b7280',
                      }}
                    />
                    <div
                      className="absolute left-4 top-8 bottom-0 w-px"
                      style={{ backgroundColor: 'rgba(107,114,128,0.3)' }}
                    />

                    <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
                      <div className="md:col-span-2 font-mono text-xs text-nexus-muted whitespace-nowrap">
                        {formatTime(event.timestamp)}
                      </div>

                      <div className="md:col-span-1">
                        <StatusBadge status={event.severity} type="severity" />
                      </div>

                      <div className="md:col-span-3 font-mono text-sm font-bold text-white">
                        {event.event_type}
                      </div>

                      <div className="md:col-span-2 text-sm">
                        <span className="text-nexus-muted">{event.entity_type} </span>
                        <code className="bg-nexus-border/40 rounded px-1.5 py-0.5 text-xs text-white">
                          {truncateText(event.entity_id, 16)}
                        </code>
                      </div>

                      <div className="md:col-span-3 text-sm text-nexus-text min-w-0">
                        <div
                          onClick={(e) => {
                            if (detailsParsed.length > 120) {
                              e.stopPropagation();
                              toggleDetails(event.id);
                            }
                          }}
                        >
                          <span className="text-nexus-muted">
                            {truncateText(reasonText, 100)}
                          </span>
                          {detailsParsed.length > 120 && (
                            <span
                              className="ml-2 text-xs text-nexus-accent hover:underline"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleDetails(event.id);
                              }}
                            >
                              [{isExpanded ? 'collapse' : 'expand'}]
                            </span>
                          )}
                        </div>
                        {isExpanded && (
                          <pre className="mt-2 bg-black/30 p-2 rounded overflow-auto text-xs max-h-40 scrollbar-thin">
                            {detailsParsed}
                          </pre>
                        )}
                      </div>

                      <div className="md:col-span-1">
                        {event.release_version && (
                          <StatusBadge status="ACTIVE" type="release" />
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="mt-4 pt-4 border-t border-nexus-border text-sm text-nexus-muted text-center">
          Showing {events.length} events{eventsPoll.data?.count ? ` of ${eventsPoll.data.count} total` : ''}
        </div>
      </Card>

      {selectedEvent && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setSelectedEvent(null)}
        >
          <div
            className="w-full max-w-3xl max-h-[85vh] overflow-hidden rounded-xl border border-nexus-border bg-nexus-panel shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-nexus-border p-5">
              <div>
                <h3 className="text-lg font-bold text-white font-mono">{selectedEvent.event_type}</h3>
                <p className="text-sm text-nexus-muted mt-0.5">
                  {formatDate(selectedEvent.timestamp)}
                </p>
              </div>
              <Button variant="secondary" size="sm" onClick={() => setSelectedEvent(null)}>
                CLOSE
              </Button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto max-h-[calc(85vh-80px)] scrollbar-thin">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-xs font-medium uppercase tracking-wider text-nexus-muted">Timestamp</label>
                  <div className="font-mono text-sm text-white">{formatDate(selectedEvent.timestamp)}</div>
                  <div className="font-mono text-xs text-nexus-muted">{formatTime(selectedEvent.timestamp)}</div>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium uppercase tracking-wider text-nexus-muted">Severity</label>
                  <div>
                    <StatusBadge status={selectedEvent.severity} type="severity" />
                  </div>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium uppercase tracking-wider text-nexus-muted">Entity Type</label>
                  <div className="text-sm text-white">{selectedEvent.entity_type}</div>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium uppercase tracking-wider text-nexus-muted">Entity ID</label>
                  <code className="inline-block bg-nexus-border/40 rounded px-2 py-1 text-xs text-white">
                    {selectedEvent.entity_id}
                  </code>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium uppercase tracking-wider text-nexus-muted">Worker ID</label>
                  <code className="inline-block bg-nexus-border/40 rounded px-2 py-1 text-xs text-white">
                    {selectedEvent.worker_id || '—'}
                  </code>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium uppercase tracking-wider text-nexus-muted">Release ID</label>
                  <code className="inline-block bg-nexus-border/40 rounded px-2 py-1 text-xs text-white">
                    {selectedEvent.release_id || '—'}
                  </code>
                </div>
                <div className="space-y-1 md:col-span-2">
                  <label className="text-xs font-medium uppercase tracking-wider text-nexus-muted">Reason</label>
                  <div className="text-sm text-white whitespace-pre-wrap">{selectedEvent.reason || '—'}</div>
                </div>
                <div className="space-y-1 md:col-span-2">
                  <label className="text-xs font-medium uppercase tracking-wider text-nexus-muted">Details (JSON)</label>
                  <pre className="bg-black/30 p-3 rounded overflow-auto text-xs text-nexus-text max-h-64 scrollbar-thin">
                    {parseDetails(selectedEvent.details) || '—'}
                  </pre>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
