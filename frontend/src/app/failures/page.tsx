'use client';

import { useState } from 'react';
import { Card } from '@/components/ui/Card';
import api from '@/lib/api';

const failures = [
  {
    key: 'crash',
    title: 'Worker Crash',
    description: 'Crash a worker during active processing.',
  },
  {
    key: 'kill',
    title: 'Worker Kill',
    description: 'Kill a worker and test recovery.',
  },
  {
    key: 'slow',
    title: 'Worker Slow',
    description: 'Make a worker process work slowly.',
  },
  {
    key: 'duplicate',
    title: 'Duplicate Work',
    description: 'Inject duplicate work delivery.',
  },
  {
    key: 'dependency',
    title: 'Dependency Break',
    description: 'Break an external dependency.',
  },
  {
    key: 'bad-release',
    title: 'Bad Release',
    description: 'Mark the active release as unhealthy.',
  },
];

export default function FailureInjectionPage() {
  const [workerId, setWorkerId] = useState('');
  const [workId, setWorkId] = useState('');
  const [releaseVersion, setReleaseVersion] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const runFailure = async (key: string) => {
    try {
      setBusy(true);
      setMessage('');

      if (key === 'crash') {
        await api.failures.crashWorker(workerId);
      }

      if (key === 'kill') {
        await api.failures.killWorker(workerId);
      }

      if (key === 'slow') {
        await api.failures.slowWorker(workerId);
      }

      if (key === 'duplicate') {
        await api.failures.duplicateWork(workId);
      }

      if (key === 'dependency') {
        await api.failures.breakDependency();
      }

      if (key === 'bad-release') {
        await api.failures.badRelease(releaseVersion);
      }

      setMessage(`Failure injected: ${key}`);
    } catch (error: any) {
      setMessage(
        error?.message || 'Failed to inject failure'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-bold text-white">
          Failure Injection
        </h1>

        <p className="mt-1 text-sm text-nexus-muted">
          Controlled failure scenarios for testing recovery,
          retries and incident handling.
        </p>
      </div>

      <div className="rounded-md border border-yellow-500/30 bg-yellow-500/10 p-4 text-sm text-yellow-400">
        ⚠️ These controls intentionally create failures in the
        running system. Use them only during the demo/test.
      </div>

      {message && (
        <div className="rounded-md border border-nexus-border bg-nexus-panel p-3 text-sm text-white">
          {message}
        </div>
      )}

      <Card title="Failure Controls">
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label className="mb-2 block text-xs text-nexus-muted">
              Worker ID
            </label>

            <input
              value={workerId}
              onChange={(e) =>
                setWorkerId(e.target.value)
              }
              placeholder="worker-1"
              className="w-full rounded-md border border-nexus-border bg-nexus-bg px-3 py-2 text-sm text-white"
            />
          </div>

          <div>
            <label className="mb-2 block text-xs text-nexus-muted">
              Work ID
            </label>

            <input
              value={workId}
              onChange={(e) =>
                setWorkId(e.target.value)
              }
              placeholder="work-123"
              className="w-full rounded-md border border-nexus-border bg-nexus-bg px-3 py-2 text-sm text-white"
            />
          </div>

          <div>
            <label className="mb-2 block text-xs text-nexus-muted">
              Release Version
            </label>

            <input
              value={releaseVersion}
              onChange={(e) =>
                setReleaseVersion(e.target.value)
              }
              placeholder="2.0.0"
              className="w-full rounded-md border border-nexus-border bg-nexus-bg px-3 py-2 text-sm text-white"
            />
          </div>
        </div>
      </Card>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {failures.map((failure) => (
          <Card key={failure.key}>
            <div className="flex h-full flex-col">
              <h2 className="text-base font-semibold text-white">
                {failure.title}
              </h2>

              <p className="mt-2 flex-1 text-sm text-nexus-muted">
                {failure.description}
              </p>

              <button
                disabled={
                  busy ||
                  ((failure.key === 'crash' ||
                    failure.key === 'kill' ||
                    failure.key === 'slow') &&
                    !workerId) ||
                  (failure.key === 'duplicate' &&
                    !workId) ||
                  (failure.key === 'bad-release' &&
                    !releaseVersion)
                }
                onClick={() =>
                  runFailure(failure.key)
                }
                className="mt-5 rounded-md border border-red-500/40 bg-red-500/10 px-4 py-2 text-sm font-semibold text-red-400 hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Inject Failure
              </button>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}