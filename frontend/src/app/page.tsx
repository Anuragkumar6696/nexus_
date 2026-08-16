'use client';

import Link from 'next/link';
import { useMemo, useRef } from 'react';
import MetricCard from '@/components/ui/MetricCard';
import { Card, CardSection } from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import StatusBadge from '@/components/ui/StatusBadge';
import { usePolling } from '@/hooks/usePolling';
import api from '@/lib/api';
import {
  Incident,
  Release,
  AuditEvent,
  CacheItem,
  WorkCounts,
  WorkerCounts,
} from '@/types';
import { formatTime, formatDuration, formatNumber, truncate } from '@/lib/utils';

function isBackendUnavailable(errors: (Error | undefined)[]): boolean {
  return errors.some((e) => e !== undefined);
}

function BackendUnavailableBanner() {
  return (
    <div className="mb-6 rounded-lg border-2 border-red-500 bg-red-500/10 p-4">
      <div className="flex items-center gap-3">
        <span className="text-2xl">🔴</span>
        <div>
          <h3 className="text-lg font-bold text-red-400">NEXUS BACKEND UNAVAILABLE</h3>
          <p className="text-sm text-red-300/80">
            Cannot reach backend server — dashboard data may be stale.
          </p>
        </div>
      </div>
    </div>
  );
}

function IncidentPanel({
  incidents,
  healthData,
  releases,
  onRollback,
  scrollRef,
}: {
  incidents: Incident[];
  healthData: {
    work_counts: WorkCounts;
  } | null;
  releases: Release[];
  onRollback: (releaseId: string) => void;
  scrollRef: React.RefObject<HTMLDivElement>;
}) {
  const active = incidents.filter((i) => i.status === 'ACTIVE');
  if (active.length === 0) {
    return (
      <Card className="mb-6 border-2 border-green-500/40 bg-green-500/5">
        <div className="flex items-center gap-3 py-2">
          <span className="text-3xl">✓</span>
          <div>
            <h3 className="text-xl font-bold text-green-400">
              NO ACTIVE INCIDENTS
            </h3>
            <p className="text-sm text-green-300/80 mt-1">
              System operating within normal parameters
            </p>
          </div>
        </div>
      </Card>
    );
  }

  const latest = active.sort((a, b) => b.started_at - a.started_at)[0];
  const isCritical =
    latest.title.toLowerCase().includes('critical') ||
    latest.title.toLowerCase().includes('outage') ||
    (healthData &&
      (healthData.work_counts.DEAD > 0 ||
        healthData.work_counts.RETRYING > healthData.work_counts.PROCESSING));
  const headerColor = isCritical ? 'red' : 'amber';

  const suspectedReleaseObj = latest.suspected_release
    ? releases.find(
        (r) => r.version === latest.suspected_release || r.id === latest.suspected_release
      )
    : null;

  return (
    <div
      ref={scrollRef}
      className={`mb-6 rounded-lg border-2 p-6 ${
        headerColor === 'red'
          ? 'border-red-500 bg-red-500/5'
          : 'border-amber-500 bg-amber-500/5'
      }`}
    >
      <div className="flex items-start justify-between mb-4">
        <div>
          <div
            className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-sm font-bold ${
              headerColor === 'red'
                ? 'bg-red-500/20 text-red-400'
                : 'bg-amber-500/20 text-amber-400'
            }`}
          >
            <span>{headerColor === 'red' ? '🔴' : '🟡'}</span>
            <span>{headerColor === 'red' ? 'ACTIVE INCIDENT' : 'DEGRADED INCIDENT'}</span>
          </div>
          <h2 className="mt-3 text-3xl font-bold text-white">{latest.title}</h2>
        </div>
        <div className="flex gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              document
                .getElementById('incident-details')
                ?.scrollIntoView({ behavior: 'smooth' })
            }
          >
            VIEW INCIDENT
          </Button>
          <Link href="/timeline">
            <Button variant="secondary" size="sm">
              VIEW TIMELINE
            </Button>
          </Link>
          {latest.suspected_release && suspectedReleaseObj && (
            <Button
              variant="danger"
              size="sm"
              onClick={() => onRollback(suspectedReleaseObj.id)}
            >
              ROLLBACK
            </Button>
          )}
        </div>
      </div>

      <div id="incident-details" className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-4">
        <div className="space-y-4">
          <div>
            <p className="text-xs uppercase tracking-wider text-nexus-muted mb-1">
              Started At
            </p>
            <p className="font-mono text-lg text-white">{formatTime(latest.started_at)}</p>
          </div>

          {latest.suspected_release && (
            <div>
              <p className="text-xs uppercase tracking-wider text-nexus-muted mb-1">
                What Changed
              </p>
              <p className="text-sm text-white">
                Release{' '}
                <span className="inline-flex items-center rounded bg-nexus-accent/20 px-2 py-0.5 font-mono text-sm text-nexus-accent">
                  v{latest.suspected_release}
                </span>{' '}
                deployed at{' '}
                {suspectedReleaseObj?.deployed_at
                  ? formatTime(suspectedReleaseObj.deployed_at)
                  : '—'}
              </p>
            </div>
          )}

          <div>
            <p className="text-xs uppercase tracking-wider text-nexus-muted mb-1">
              Affected
            </p>
            <p className="text-sm text-white">
              <span className="font-bold text-lg">
                {formatNumber(latest.affected_count)}
              </span>{' '}
              work items
              {healthData && (
                <span className="text-nexus-muted ml-2">
                  (DEAD: {healthData.work_counts.DEAD} · RETRYING:{' '}
                  {healthData.work_counts.RETRYING} · PROCESSING:{' '}
                  {healthData.work_counts.PROCESSING})
                </span>
              )}
            </p>
          </div>
        </div>

        <div className="space-y-4">
          {latest.nexus_action && (
            <div>
              <p className="text-xs uppercase tracking-wider text-nexus-muted mb-1">
                🤖 NEXUS ACTION
              </p>
              <p className="text-sm text-white bg-nexus-border/40 rounded p-2 font-mono">
                {latest.nexus_action}
              </p>
            </div>
          )}

          {latest.investigate_first && (
            <div>
              <p className="text-xs uppercase tracking-wider text-nexus-muted mb-1">
                🔍 INVESTIGATE FIRST
              </p>
              <p className="text-sm text-white bg-nexus-border/40 rounded p-2 font-mono">
                {latest.investigate_first}
              </p>
            </div>
          )}

          {latest.suspected_release && (
            <div>
              <p className="text-xs uppercase tracking-wider text-nexus-muted mb-1">
                Suspected Release
              </p>
              <StatusBadge
                status={latest.suspected_release}
                type="release"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function DataDisagreementSection({ cacheItems }: { cacheItems: CacheItem[] }) {
  const issues = cacheItems.filter((c) => c.disagreement || c.status === 'STALE');

  return (
    <Card title="Data Disagreement & Cache Health" className="mt-6">
      <CardSection>
        {issues.length === 0 ? (
          <div className="py-4 text-center text-nexus-muted text-sm">
            ✓ All cache entries consistent and fresh
          </div>
        ) : (
          <div className="space-y-3">
            {issues.map((item) => (
              <div
                key={item.cache_key}
                className="rounded border border-nexus-border p-3 bg-nexus-bg/40"
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="font-mono text-sm font-semibold text-white">
                    {item.cache_key}
                  </span>
                  <div className="flex items-center gap-2">
                    {item.disagreement ? (
                      <span className="inline-flex items-center rounded-full bg-amber-500/20 px-2.5 py-0.5 text-xs font-semibold text-amber-400 border border-amber-500/30">
                        ⚠️ DISAGREEMENT
                      </span>
                    ) : (
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold border ${
                          item.status === 'STALE'
                            ? 'bg-red-500/20 text-red-400 border-red-500/30'
                            : 'bg-green-500/20 text-green-400 border-green-500/30'
                        }`}
                      >
                        {item.status}
                      </span>
                    )}
                    <span className="text-xs text-nexus-muted">
                      age: {formatDuration(item.age_seconds * 1000)}
                    </span>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <p className="text-nexus-muted mb-1">Database value</p>
                    <pre className="bg-nexus-panel rounded p-2 overflow-x-auto text-nexus-text max-h-20 overflow-y-auto">
                      {typeof item.db_value === 'string'
                        ? item.db_value
                        : JSON.stringify(item.db_value ?? 'null')}
                    </pre>
                  </div>
                  <div>
                    <p className="text-nexus-muted mb-1">Cache value</p>
                    <pre className="bg-nexus-panel rounded p-2 overflow-x-auto text-nexus-text max-h-20 overflow-y-auto">
                      {typeof item.value === 'string'
                        ? item.value
                        : JSON.stringify(item.value ?? 'null')}
                    </pre>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardSection>
    </Card>
  );
}

function RecentTimeline({ events }: { events: AuditEvent[] }) {
  const display = events.slice(0, 10);

  return (
    <Card
      title="Recent Timeline"
      subtitle="Latest system events"
      className="mt-6"
    >
      <CardSection>
        {display.length === 0 ? (
          <div className="py-4 text-center text-nexus-muted text-sm">
            No events yet
          </div>
        ) : (
          <div className="space-y-2">
            {display.map((ev) => (
              <div
                key={ev.id}
                className="flex items-start gap-3 py-2 border-b border-nexus-border/50 last:border-0"
              >
                <span className="font-mono text-xs text-nexus-muted whitespace-nowrap mt-0.5">
                  {formatTime(ev.timestamp)}
                </span>
                <StatusBadge status={ev.severity} type="severity" />
                <div className="flex-1 min-w-0">
                  <span className="text-sm font-medium text-white">
                    {ev.event_type}
                  </span>
                  <span className="text-nexus-muted text-xs ml-2">
                    {truncate(ev.entity_id, 24)}
                  </span>
                  {ev.reason && (
                    <p className="text-xs text-nexus-muted mt-0.5 truncate">
                      {ev.reason}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="mt-4 pt-3 border-t border-nexus-border">
          <Link href="/timeline" className="text-sm text-nexus-accent hover:underline">
            View all →
          </Link>
        </div>
      </CardSection>
    </Card>
  );
}

export default function Page() {
  const incidentRef = useRef<HTMLDivElement>(null);

  const incidentsPoll = usePolling(() => api.incidents.list(), 3000);
  const healthPoll = usePolling(() => api.health.get(), 3000);
  const metricsPoll = usePolling(() => api.metrics.get(), 3000);
  const releasesPoll = usePolling(() => api.releases.list(), 5000);
  const cachePoll = usePolling(() => api.cache.list(), 5000);
  const timelinePoll = usePolling(() => api.events.timeline({ limit: 20 }), 5000);

  const errors = [
    incidentsPoll.error,
    healthPoll.error,
    metricsPoll.error,
    releasesPoll.error,
    cachePoll.error,
    timelinePoll.error,
  ];
  const backendDown = isBackendUnavailable(errors);

  const incidents = incidentsPoll.data?.active ?? [];
  const allReleases = releasesPoll.data?.items ?? [];
  const activeRelease = releasesPoll.data?.active;
  const cacheItems = cachePoll.data?.items ?? [];
  const timelineEvents = timelinePoll.data?.events ?? [];

  const metrics = metricsPoll.data?.metrics;
  const workCounts = metrics?.work;
  const workerCounts: WorkerCounts | undefined = metrics?.workers;
  const queue = metrics?.queue;
  const rates = metrics?.rates;
  const recovery = metrics?.recovery;
  const recentBuckets = metrics?.recent_buckets ?? [];

  const healthWorkCounts = healthPoll.data?.work_counts;

  const totalRetriesRecent = recentBuckets.reduce(
    (acc, b) => acc + (b.retries_scheduled ?? 0),
    0
  );

  const totalWorkers = workerCounts
    ? workerCounts.READY +
      workerCounts.BUSY +
      workerCounts.DEGRADED +
      workerCounts.FAILED +
      workerCounts.QUARANTINED +
      workerCounts.STARTING +
      workerCounts.STOPPED
    : 0;

  const previousRelease = useMemo(() => {
    if (!activeRelease) return null;
    const prev = allReleases.find(
      (r) => r.version === activeRelease.previous_version
    );
    if (prev) return prev;
    const rolledBack = allReleases
      .filter((r) => r.status === 'ROLLED_BACK')
      .sort((a, b) => (b.rolled_back_at ?? 0) - (a.rolled_back_at ?? 0));
    return rolledBack[0] ?? null;
  }, [activeRelease, allReleases]);

  const activeIncidentSuspectedRelease = incidents.find((i) => i.suspected_release)
    ?.suspected_release;

  const handleRollback = async (releaseId: string) => {
    try {
      await api.releases.rollback(releaseId);
    } catch {
      /* ignore — polling will reflect state */
    }
  };

  return (
    <div className="p-6">
      {backendDown && <BackendUnavailableBanner />}

      <IncidentPanel
        incidents={incidents}
        healthData={healthPoll.data ?? null}
        releases={allReleases}
        onRollback={handleRollback}
        scrollRef={incidentRef}
      />

      <Card title="Work Metrics" subtitle="Current work item status distribution">
        <CardSection>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-7 gap-4">
            <MetricCard
              label="Pending"
              value={formatNumber(workCounts?.PENDING)}
              status="neutral"
            />
            <MetricCard
              label="Processing"
              value={formatNumber(workCounts?.PROCESSING)}
              status="neutral"
            />
            <MetricCard
              label="Retrying"
              value={formatNumber(workCounts?.RETRYING)}
              status={
                workCounts && workCounts.RETRYING > 0 ? 'bad' : 'neutral'
              }
            />
            <MetricCard
              label="Completed"
              value={formatNumber(workCounts?.COMPLETED)}
              status="good"
            />
            <MetricCard
              label="Dead"
              value={formatNumber(workCounts?.DEAD)}
              status={workCounts && workCounts.DEAD > 0 ? 'bad' : 'neutral'}
            />
            <MetricCard
              label="Queue Depth"
              value={formatNumber(queue?.depth)}
              status="neutral"
            />
            <MetricCard
              label="Oldest Job Age"
              value={formatDuration(queue?.oldest_pending_age_ms)}
              status="neutral"
            />
          </div>
        </CardSection>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 mt-6">
        <Card title="Workers" subtitle="Worker pool health">
          <CardSection>
            <div className="grid grid-cols-2 gap-3">
              <MetricCard
                label="Healthy"
                value={formatNumber(
                  (workerCounts?.READY ?? 0) + (workerCounts?.BUSY ?? 0)
                )}
                status="good"
              />
              <MetricCard
                label="Degraded"
                value={formatNumber(workerCounts?.DEGRADED)}
                status={
                  workerCounts && workerCounts.DEGRADED > 0 ? 'bad' : 'neutral'
                }
              />
              <MetricCard
                label="Failed"
                value={formatNumber(workerCounts?.FAILED)}
                status={
                  workerCounts && workerCounts.FAILED > 0 ? 'bad' : 'neutral'
                }
              />
              <MetricCard
                label="Quarantined"
                value={formatNumber(workerCounts?.QUARANTINED)}
                status="neutral"
              />
              <MetricCard
                label="Total Workers"
                value={formatNumber(totalWorkers)}
                status="neutral"
              />
            </div>
          </CardSection>
        </Card>

        <Card title="Retries" subtitle="Retry flow activity">
          <CardSection>
            <div className="grid grid-cols-1 gap-3">
              <MetricCard
                label="Retry Count (Recent)"
                value={formatNumber(totalRetriesRecent)}
                status="neutral"
              />
              <MetricCard
                label="Retry Rate"
                value={
                  rates?.retry_rate_per_sec != null
                    ? `${rates.retry_rate_per_sec.toFixed(2)}/s`
                    : '—'
                }
                subtext={
                  rates?.failed_per_sec != null
                    ? `Failed: ${rates.failed_per_sec.toFixed(2)}/s`
                    : undefined
                }
                status="neutral"
              />
            </div>
          </CardSection>
        </Card>

        <Card title="Recovery" subtitle="Backoff & recovery status">
          <CardSection>
            <div className="grid grid-cols-1 gap-3">
              <MetricCard
                label="Recovery Active"
                value={recovery?.active ? 'Yes' : 'No'}
                status={recovery?.active ? 'bad' : 'good'}
              />
              <MetricCard
                label="Recovery Rate"
                value={
                  recovery
                    ? `${recovery.current_rate_per_sec.toFixed(1)}/${recovery.max_rate_per_sec.toFixed(1)}/s`
                    : '—'
                }
                subtext={recovery ? `${recovery.tokens} tokens` : undefined}
                status="neutral"
              />
              <MetricCard
                label="Backlog Age"
                value={formatDuration(queue?.oldest_pending_age_ms)}
                status="neutral"
              />
            </div>
          </CardSection>
        </Card>

        <Card title="Releases" subtitle="Deployment status">
          <CardSection>
            <div className="space-y-3">
              <div>
                <p className="text-xs uppercase tracking-wider text-nexus-muted mb-1">
                  Current Active Release
                </p>
                {activeRelease ? (
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-bold text-white">
                      v{activeRelease.version}
                    </span>
                    <StatusBadge status="ACTIVE" type="release" />
                  </div>
                ) : (
                  <span className="text-nexus-muted text-sm">—</span>
                )}
                {activeRelease?.deployed_at && (
                  <p className="text-xs text-nexus-muted mt-1 font-mono">
                    deployed {formatTime(activeRelease.deployed_at)}
                  </p>
                )}
              </div>
              <div className="pt-2 border-t border-nexus-border/50">
                <p className="text-xs uppercase tracking-wider text-nexus-muted mb-1">
                  Previous Release
                </p>
                {previousRelease ? (
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm text-white">
                      v{previousRelease.version}
                    </span>
                    <StatusBadge status={previousRelease.status} type="release" />
                  </div>
                ) : (
                  <span className="text-nexus-muted text-sm">—</span>
                )}
              </div>
              <div className="pt-2 border-t border-nexus-border/50">
                <p className="text-xs uppercase tracking-wider text-nexus-muted mb-1">
                  Suspected Release
                </p>
                {activeIncidentSuspectedRelease ? (
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm text-amber-400">
                      v{activeIncidentSuspectedRelease}
                    </span>
                    <StatusBadge status="BAD" type="release" />
                  </div>
                ) : (
                  <span className="text-nexus-muted text-sm">—</span>
                )}
              </div>
            </div>
          </CardSection>
        </Card>
      </div>

      <DataDisagreementSection cacheItems={cacheItems} />

      <RecentTimeline events={timelineEvents} />
    </div>
  );
}
