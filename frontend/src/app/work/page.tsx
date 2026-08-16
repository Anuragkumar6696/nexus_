'use client';

import { useMemo, useState } from 'react';
import { Card } from '@/components/ui/Card';
import MetricCard from '@/components/ui/MetricCard';
import StatusBadge from '@/components/ui/StatusBadge';
import { usePolling } from '@/hooks/usePolling';
import api from '@/lib/api';
import type { WorkItem, WorkStatus } from '@/types';
import { formatDate, formatNumber } from '@/lib/utils';

export default function WorkPage() {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');

  const {
    data: summaryResponse,
    error: summaryError,
  } = usePolling(() => api.work.summary(), 3000);

  const {
    data: workResponse,
    error: workError,
  } = usePolling(
    () =>
      api.work.list({
        status: status || undefined,
        limit: 100,
      }),
    3000
  );

  const summary = summaryResponse?.data ?? summaryResponse;
  const workItems: WorkItem[] =
    workResponse?.data ?? workResponse?.items ?? [];

  const filteredItems = useMemo(() => {
    const value = search.trim().toLowerCase();

    if (!value) {
      return workItems;
    }

    return workItems.filter((item) =>
      [
        item.id,
        item.type,
        item.status,
        item.assigned_to,
        item.processed_by,
        item.release_version,
      ]
        .filter(Boolean)
        .some((field) =>
          String(field).toLowerCase().includes(value)
        )
    );
  }, [workItems, search]);

  const counts = summary?.by_status;

  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-bold text-white">
          Work
        </h1>

        <p className="mt-1 text-sm text-nexus-muted">
          Monitor work state, retries, workers and terminal outcomes.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
        <MetricCard
          label="Pending"
          value={formatNumber(counts?.PENDING)}
          status="neutral"
        />

        <MetricCard
          label="Processing"
          value={formatNumber(counts?.PROCESSING)}
          status="neutral"
        />

        <MetricCard
          label="Retrying"
          value={formatNumber(counts?.RETRYING)}
          status="warning"
        />

        <MetricCard
          label="Completed"
          value={formatNumber(counts?.COMPLETED)}
          status="success"
        />

        <MetricCard
          label="Dead"
          value={formatNumber(counts?.DEAD)}
          status={counts?.DEAD ? 'danger' : 'neutral'}
        />
      </div>

      <Card
        title="Work Items"
        subtitle="Live work queue and processing state"
      >
        <div className="mb-5 flex flex-col gap-3 md:flex-row">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search work ID, type, worker..."
            className="flex-1 rounded-md border border-nexus-border bg-nexus-bg px-4 py-2 text-sm text-white outline-none focus:border-nexus-accent"
          />

          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="rounded-md border border-nexus-border bg-nexus-bg px-4 py-2 text-sm text-white outline-none"
          >
            <option value="">All Statuses</option>
            <option value="PENDING">Pending</option>
            <option value="PROCESSING">Processing</option>
            <option value="RETRYING">Retrying</option>
            <option value="COMPLETED">Completed</option>
            <option value="DEAD">Dead</option>
          </select>
        </div>

        {(summaryError || workError) && (
          <div className="mb-4 rounded-md border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-400">
            Unable to load some work data.
          </div>
        )}

        {filteredItems.length === 0 ? (
          <div className="py-12 text-center text-sm text-nexus-muted">
            No work items found.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-nexus-border text-xs uppercase tracking-wider text-nexus-muted">
                  <th className="px-3 py-3">Work ID</th>
                  <th className="px-3 py-3">Type</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-3 py-3">Attempts</th>
                  <th className="px-3 py-3">Worker</th>
                  <th className="px-3 py-3">Release</th>
                  <th className="px-3 py-3">Updated</th>
                </tr>
              </thead>

              <tbody>
                {filteredItems.map((item) => (
                  <tr
                    key={item.id}
                    className="border-b border-nexus-border/50 hover:bg-nexus-border/20"
                  >
                    <td className="px-3 py-3 font-mono text-xs text-white">
                      {item.id}
                    </td>

                    <td className="px-3 py-3 text-nexus-muted">
                      {item.type}
                    </td>

                    <td className="px-3 py-3">
                      <StatusBadge
                        status={item.status}
                        type="work"
                      />
                    </td>

                    <td className="px-3 py-3 text-white">
                      {item.attempts}
                      <span className="text-nexus-muted">
                        {' / '}
                        {item.max_attempts}
                      </span>
                    </td>

                    <td className="px-3 py-3 font-mono text-xs text-nexus-muted">
                      {item.assigned_to ||
                        item.processed_by ||
                        '—'}
                    </td>

                    <td className="px-3 py-3">
                      {item.release_version ? (
                        <span className="rounded bg-nexus-accent/10 px-2 py-1 font-mono text-xs text-nexus-accent">
                          v{item.release_version}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>

                    <td className="px-3 py-3 text-xs text-nexus-muted">
                      {formatDate(item.updated_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="mt-4 text-xs text-nexus-muted">
          Showing {filteredItems.length} of {workItems.length} work items
        </div>
      </Card>
    </div>
  );
}