'use client';

import { useState } from 'react';
import { Card } from '@/components/ui/Card';
import StatusBadge from '@/components/ui/StatusBadge';
import api from '@/lib/api';
import { usePolling } from '@/hooks/usePolling';

export default function ReleasesPage() {
  const [version, setVersion] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const { data, error: loadError } = usePolling(
    () => api.releases.list(),
    3000
  );

  // Robustly extract releases array from any possible API response wrapper structure
  const rawData = data?.data ?? data;
  const releases = Array.isArray(rawData)
    ? rawData
    : Array.isArray(rawData?.releases)
    ? rawData.releases
    : Array.isArray(rawData?.items)
    ? rawData.items
    : Array.isArray(rawData?.data)
    ? rawData.data
    : [];

  const action = async (fn: () => Promise<any>) => {
    try {
      setBusy(true);
      setError('');
      await fn();
      setVersion('');
      window.location.reload();
    } catch (e: any) {
      setError(e?.message || 'Operation failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Releases</h1>
        <p className="mt-1 text-sm text-nexus-muted">
          Manage deployments, release health and rollback.
        </p>
      </div>

      <Card title="Create Release" subtitle="Register a new release">
        <div className="flex gap-3">
          <input
            value={version}
            onChange={(e) => setVersion(e.target.value)}
            placeholder="Version e.g. 1.0.0"
            className="flex-1 rounded-md border border-nexus-border bg-nexus-bg px-4 py-2 text-sm text-white outline-none focus:border-nexus-accent"
          />

          <button
            disabled={!version.trim() || busy}
            onClick={() =>
              action(() => api.releases.create({ version: version.trim() }))
            }
            className="rounded-md bg-nexus-accent px-5 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            {busy ? 'Creating...' : 'Create'}
          </button>
        </div>
      </Card>

      {(error || loadError) && (
        <div className="rounded-md border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-400">
          {error || 'Unable to load releases'}
        </div>
      )}

      <Card
        title="Release History"
        subtitle="Current and previous deployments"
      >
        {releases.length === 0 ? (
          <div className="py-10 text-center text-sm text-nexus-muted">
            No releases found. Create your first release above to get started.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-nexus-border text-xs uppercase text-nexus-muted">
                  <th className="px-3 py-3">Version</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-3 py-3">Created</th>
                  <th className="px-3 py-3">Actions</th>
                </tr>
              </thead>

              <tbody>
                {releases.map((release: any) => (
                  <tr
                    key={release.id || release.version}
                    className="border-b border-nexus-border/50 hover:bg-nexus-border/20"
                  >
                    <td className="px-3 py-4 font-mono text-white">
                      v{release.version}
                    </td>

                    <td className="px-3 py-4">
                      <StatusBadge
                        status={release.status || 'UNKNOWN'}
                        type="release"
                      />
                    </td>

                    <td className="px-3 py-4 text-xs text-nexus-muted">
                      {release.created_at
                        ? new Date(release.created_at).toLocaleString()
                        : '—'}
                    </td>

                    <td className="px-3 py-4">
                      <div className="flex gap-2">
                        <button
                          disabled={busy}
                          onClick={() =>
                            action(() =>
                              api.releases.deploy(release.version)
                            )
                          }
                          className="rounded border border-nexus-border px-3 py-1.5 text-xs text-white hover:bg-nexus-border disabled:opacity-50"
                        >
                          Deploy
                        </button>

                        <button
                          disabled={busy}
                          onClick={() =>
                            action(() =>
                              api.releases.rollback(release.version)
                            )
                          }
                          className="rounded border border-yellow-500/40 px-3 py-1.5 text-xs text-yellow-400 hover:bg-yellow-500/10 disabled:opacity-50"
                        >
                          Rollback
                        </button>

                        <button
                          disabled={busy}
                          onClick={() =>
                            action(() =>
                              api.releases.markBad(release.version)
                            )
                          }
                          className="rounded border border-red-500/40 px-3 py-1.5 text-xs text-red-400 hover:bg-red-500/10 disabled:opacity-50"
                        >
                          Mark Bad
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}