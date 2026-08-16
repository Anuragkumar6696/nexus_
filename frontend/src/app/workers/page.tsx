'use client';

import { useState, useEffect } from 'react';
import StatusBadge from '@/components/ui/StatusBadge';
import MetricCard from '@/components/ui/MetricCard';
import { Card, CardSection } from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import { usePolling } from '@/hooks/usePolling';
import api from '@/lib/api';
import type { Worker, WorkerStatus, WorkerBelief } from '@/types';
import { formatTime, formatDuration, formatDate } from '@/lib/utils';

type ActionType = 'restart' | 'stop' | 'quarantine';

interface Toast {
  id: number;
  type: 'success' | 'error';
  message: string;
}

function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const addToast = (type: 'success' | 'error', message: string) => {
    const id = Date.now();
    setToasts((prev) => [...prev, { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  };

  return { toasts, addToast };
}

function ToastContainer({ toasts }: { toasts: Toast[] }) {
  return (
    <div className="fixed top-4 right-4 z-50 space-y-2">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`px-4 py-3 rounded-lg border shadow-lg text-sm font-medium ${
            toast.type === 'success'
              ? 'bg-green-900/90 border-green-600 text-green-100'
              : 'bg-red-900/90 border-red-600 text-red-100'
          }`}
        >
          {toast.message}
        </div>
      ))}
    </div>
  );
}

function MetricIcon({ type }: { type: 'healthy' | 'degraded' | 'failed' | 'quarantined' | 'total' }) {
  const icons: Record<string, string> = {
    healthy: '✅',
    degraded: '⚠️',
    failed: '❌',
    quarantined: '🔒',
    total: '👷',
  };
  return <span>{icons[type]}</span>;
}

function InfoRow({ label, value, valueClass = '' }: { label: string; value: React.ReactNode; valueClass?: string }) {
  return (
    <div className="flex items-center justify-between py-1.5 text-sm">
      <span className="text-nexus-muted">{label}</span>
      <span className={`font-mono ${valueClass}`}>{value}</span>
    </div>
  );
}

function WorkerCard({
  worker,
  onSelect,
  onAction,
  loadingAction,
}: {
  worker: Worker;
  onSelect: (id: string) => void;
  onAction: (id: string, action: ActionType) => Promise<void>;
  loadingAction: { id: string; action: ActionType } | null;
}) {
  const now = Date.now();
  const heartbeatMs = worker.last_heartbeat ?? worker.last_heartbeat_at;
  const heartbeatAgeMs = heartbeatMs ? now - heartbeatMs : null;
  const isStale = heartbeatAgeMs ? heartbeatAgeMs > 5000 : true;

  const beliefAgeMs = worker.belief?.age_ms
    ?? (worker.belief?.updated_at ? now - worker.belief.updated_at : null)
    ?? heartbeatAgeMs;

  const isLoading = (action: ActionType) =>
    loadingAction?.id === worker.id && loadingAction?.action === action;

  return (
    <Card className="flex flex-col">
      <div className="flex items-start justify-between mb-2">
        <button
          onClick={() => onSelect(worker.id)}
          className="text-left font-mono text-sm font-semibold text-white hover:text-blue-400 transition-colors truncate max-w-[60%]"
          title={worker.id}
        >
          {worker.id}
        </button>
        <StatusBadge status={worker.status} type="worker" />
      </div>

      <CardSection title="Status Info">
        <InfoRow label="Status" value={<StatusBadge status={worker.status} type="worker" />} />
        <InfoRow
          label="Current Work"
          value={
            worker.current_work_id ? (
              <span className="text-blue-400 truncate inline-block max-w-[160px]" title={worker.current_work_id}>
                {worker.current_work_id}
              </span>
            ) : (
              <span className="text-green-400">Idle</span>
            )
          }
        />
        <InfoRow
          label="Health Reason"
          value={<span className={worker.health_reason ? 'text-amber-400' : ''}>{worker.health_reason || '—'}</span>}
        />
        <InfoRow
          label="Belief Age"
          value={<span className={isStale ? 'text-amber-400' : ''}>{formatDuration(beliefAgeMs)}</span>}
        />
      </CardSection>

      <CardSection title="Stats">
        <div className="grid grid-cols-2 gap-x-4">
          <InfoRow
            label="Successful"
            value={<span className="text-green-400 font-semibold">{worker.successful_jobs}</span>}
          />
          <InfoRow
            label="Failed"
            value={
              <span className={worker.failed_jobs > 0 ? 'text-red-400 font-semibold' : ''}>
                {worker.failed_jobs}
              </span>
            }
          />
          <InfoRow
            label="Consec. Fails"
            value={
              <span className={worker.consecutive_failures > 0 ? 'text-red-500 font-bold' : ''}>
                {worker.consecutive_failures}
              </span>
            }
          />
          <InfoRow label="Restarts" value={<span>{worker.restart_count}</span>} />
          <InfoRow
            label="Last Heartbeat"
            value={
              <span className={isStale ? 'text-amber-400' : ''}>
                {formatTime(heartbeatMs)}
                {isStale && heartbeatAgeMs !== null && (
                  <span className="block text-xs">{formatDuration(heartbeatAgeMs)} ago</span>
                )}
              </span>
            }
          />
          <InfoRow
            label="Last Success"
            value={<span>{formatDate(worker.last_success_at)}</span>}
          />
        </div>
      </CardSection>

      <CardSection>
        <div className="flex gap-2">
          <Button
            variant="warning"
            size="sm"
            loading={isLoading('restart')}
            onClick={() => onAction(worker.id, 'restart')}
            className="flex-1"
          >
            RESTART
          </Button>
          <Button
            variant="danger"
            size="sm"
            loading={isLoading('stop')}
            onClick={() => onAction(worker.id, 'stop')}
            className="flex-1"
          >
            STOP
          </Button>
          <Button
            variant="secondary"
            size="sm"
            loading={isLoading('quarantine')}
            onClick={() => onAction(worker.id, 'quarantine')}
            className="flex-1"
            style={{ borderColor: '#a855f7', backgroundColor: 'rgba(168, 85, 247, 0.2)', color: '#d8b4fe' }}
          >
            QUARANTINE
          </Button>
        </div>
      </CardSection>
    </Card>
  );
}

function WorkerDetailModal({
  workerId,
  onClose,
  onAction,
  loadingAction,
}: {
  workerId: string;
  onClose: () => void;
  onAction: (id: string, action: ActionType) => Promise<void>;
  loadingAction: { id: string; action: ActionType } | null;
}) {
  const { data: workerData, error: workerError } = usePolling(
    () => api.workers.get(workerId),
    3000
  );
  const { data: beliefData } = usePolling(
    () => api.workers.belief(workerId),
    3000
  );

  const worker = workerData?.worker;
  const belief = beliefData?.belief;

  const isLoading = (action: ActionType) =>
    loadingAction?.id === workerId && loadingAction?.action === action;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="relative max-w-2xl w-full max-h-[90vh] overflow-y-auto rounded-xl border border-nexus-border bg-nexus-panel shadow-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-nexus-border bg-nexus-panel px-6 py-4">
          <div className="flex items-center gap-3">
            <h3 className="font-mono text-lg font-bold text-white">{workerId}</h3>
            {worker && <StatusBadge status={worker.status} type="worker" />}
          </div>
          <Button variant="secondary" size="sm" onClick={onClose}>
            ✕ Close
          </Button>
        </div>

        <div className="p-6">
          {workerError && (
            <div className="mb-6 rounded-lg border border-red-600/50 bg-red-900/20 px-4 py-3 text-sm text-red-300">
              Failed to load worker details: {workerError.message}
            </div>
          )}

          {worker && (
            <>
              <CardSection title="Worker Details">
                <InfoRow label="ID" value={<span className="font-mono">{worker.id}</span>} />
                <InfoRow label="Status" value={<StatusBadge status={worker.status} type="worker" />} />
                <InfoRow label="Slow Mode" value={<span>{worker.slow_mode ? `Yes (${worker.slow_delay_ms}ms)` : 'No'}</span>} />
                <InfoRow label="Crash Mode" value={<span>{worker.crash_mode ? 'Yes' : 'No'}</span>} />
                <InfoRow label="Created At" value={<span>{formatDate(worker.created_at)}</span>} />
                <InfoRow label="Updated At" value={<span>{formatDate(worker.updated_at)}</span>} />
              </CardSection>

              {belief && (
                <CardSection title="Worker Belief" className="mt-6">
                  <div className="rounded-lg border border-nexus-border bg-nexus-bg/50 p-4">
                    <pre className="text-xs font-mono text-nexus-text overflow-x-auto whitespace-pre-wrap">
                      {JSON.stringify(belief, null, 2)}
                    </pre>
                  </div>
                </CardSection>
              )}

              <CardSection title="Actions" className="mt-6">
                <div className="flex gap-2">
                  <Button
                    variant="warning"
                    size="md"
                    loading={isLoading('restart')}
                    onClick={() => onAction(workerId, 'restart')}
                    className="flex-1"
                  >
                    RESTART
                  </Button>
                  <Button
                    variant="danger"
                    size="md"
                    loading={isLoading('stop')}
                    onClick={() => onAction(workerId, 'stop')}
                    className="flex-1"
                  >
                    STOP
                  </Button>
                  <Button
                    variant="secondary"
                    size="md"
                    loading={isLoading('quarantine')}
                    onClick={() => onAction(workerId, 'quarantine')}
                    className="flex-1"
                    style={{ borderColor: '#a855f7', backgroundColor: 'rgba(168, 85, 247, 0.2)', color: '#d8b4fe' }}
                  >
                    QUARANTINE
                  </Button>
                </div>
              </CardSection>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function WorkersPage() {
  const { data, error, loading, refresh } = usePolling(
    () => api.workers.list(),
    3000
  );
  const [selectedWorkerId, setSelectedWorkerId] = useState<string | null>(null);
  const [loadingAction, setLoadingAction] = useState<{ id: string; action: ActionType } | null>(null);
  const { toasts, addToast } = useToasts();

  const counts = data?.counts;
  const workers = data?.items || [];

  const healthyCount = (counts?.READY ?? 0) + (counts?.BUSY ?? 0);
  const degradedCount = counts?.DEGRADED ?? 0;
  const failedCount = counts?.FAILED ?? 0;
  const quarantinedCount = counts?.QUARANTINED ?? 0;
  const totalCount = Object.values(counts ?? {}).reduce((a, b) => a + (b as number), 0);

  const handleAction = async (id: string, action: ActionType) => {
    if (loadingAction) return;
    setLoadingAction({ id, action });

    try {
      let result;
      switch (action) {
        case 'restart':
          result = await api.workers.restart(id);
          break;
        case 'stop':
          result = await api.workers.stop(id);
          break;
        case 'quarantine':
          result = await api.workers.quarantine(id, { reason: 'Operator quarantine' });
          break;
      }

      if (result?.ok) {
        const actionMsgs: Record<ActionType, string> = {
          restart: 'Worker restarted',
          stop: 'Worker stopped',
          quarantine: 'Worker quarantined',
        };
        addToast('success', actionMsgs[action]);
        await refresh();
      } else {
        throw new Error('API returned not OK');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      const actionLabels: Record<ActionType, string> = {
        restart: 'restart',
        stop: 'stop',
        quarantine: 'quarantine',
      };
      addToast('error', `Failed to ${actionLabels[action]} worker: ${msg}`);
    } finally {
      setLoadingAction(null);
    }
  };

  return (
    <div className="p-6 space-y-6">
      <ToastContainer toasts={toasts} />

      {error && (
        <div className="rounded-lg border border-red-600/50 bg-red-900/20 px-4 py-4">
          <div className="flex items-start gap-3">
            <span className="text-2xl">🚨</span>
            <div>
              <h4 className="font-semibold text-red-300">Backend Unavailable</h4>
              <p className="mt-1 text-sm text-red-400">
                Could not connect to the NEXUS backend API. Workers data cannot be loaded.
              </p>
              <p className="mt-1 text-xs font-mono text-red-500/80">{error.message}</p>
            </div>
          </div>
        </div>
      )}

      <div>
        <h1 className="text-2xl font-bold text-white">Workers</h1>
        <p className="mt-1 text-sm text-nexus-muted">Monitor and manage all registered workers</p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
        <MetricCard
          label="Healthy"
          value={healthyCount}
          status="good"
          icon={<MetricIcon type="healthy" />}
          subtext="READY + BUSY"
        />
        <MetricCard
          label="Degraded"
          value={degradedCount}
          status={degradedCount > 0 ? 'bad' : 'neutral'}
          icon={<MetricIcon type="degraded" />}
          trend={degradedCount > 0 ? `+${degradedCount}` : undefined}
        />
        <MetricCard
          label="Failed"
          value={failedCount}
          status={failedCount > 0 ? 'bad' : 'neutral'}
          icon={<MetricIcon type="failed" />}
          trend={failedCount > 0 ? `+${failedCount}` : undefined}
        />
        <MetricCard
          label="Quarantined"
          value={quarantinedCount}
          status={quarantinedCount > 0 ? 'bad' : 'neutral'}
          icon={<MetricIcon type="quarantined" />}
        />
        <MetricCard
          label="Total"
          value={totalCount}
          status="neutral"
          icon={<MetricIcon type="total" />}
          subtext={loading ? 'Refreshing...' : 'Every 3s'}
        />
      </div>

      <div>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-white">Worker Fleet</h2>
          <Button variant="secondary" size="sm" onClick={() => refresh()} loading={loading}>
            Refresh Now
          </Button>
        </div>

        {loading && workers.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="rounded-lg border border-nexus-border bg-nexus-panel p-5 animate-pulse h-80" />
            ))}
          </div>
        ) : workers.length === 0 ? (
          <Card>
            <div className="py-12 text-center">
              <p className="text-4xl mb-4">👷</p>
              <p className="text-lg font-medium text-white">No workers registered</p>
              <p className="mt-2 text-sm text-nexus-muted">
                Workers will appear here once they register with the coordinator
              </p>
            </div>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {workers.map((worker) => (
              <WorkerCard
                key={worker.id}
                worker={worker}
                onSelect={setSelectedWorkerId}
                onAction={handleAction}
                loadingAction={loadingAction}
              />
            ))}
          </div>
        )}
      </div>

      {selectedWorkerId && (
        <WorkerDetailModal
          workerId={selectedWorkerId}
          onClose={() => setSelectedWorkerId(null)}
          onAction={handleAction}
          loadingAction={loadingAction}
        />
      )}
    </div>
  );
}
