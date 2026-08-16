'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import StatusBadge from './ui/StatusBadge';

interface HealthResponse {
  liveness: string;
  readiness: string;
  behavioral: string;
}

function usePolling<T>(url: string, intervalMs: number = 5000) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    let cancelled = false;

    const fetchData = async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        if (!cancelled) {
          setData(json);
          setError(null);
        }
      } catch (e) {
        if (!cancelled) {
          setError(e as Error);
        }
      }
    };

    fetchData();
    const id = setInterval(fetchData, intervalMs);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [url, intervalMs]);

  return { data, error };
}

const navLinks = [
  { href: '/', label: 'Overview', icon: '📊' },
  { href: '/work', label: 'Work', icon: '📋' },
  { href: '/workers', label: 'Workers', icon: '👷' },
  { href: '/releases', label: 'Releases', icon: '🚀' },
  { href: '/timeline', label: 'Timeline', icon: '⏱️' },
  { href: '/failures', label: 'Failure Injection', icon: '💥' },
];

function getOverallHealth(h: HealthResponse | null): string {
  if (!h) return 'UNAVAILABLE';
  const all = [h.liveness, h.readiness, h.behavioral];
  if (all.some((s) => s === 'FAILED' || s === 'UNHEALTHY')) return 'FAILED';
  if (all.some((s) => s === 'DEGRADED')) return 'DEGRADED';
  return 'HEALTHY';
}

export default function Layout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { data: health } = usePolling<HealthResponse>('/api/health', 5000);
  const [currentTime, setCurrentTime] = useState<Date | null>(null);

 useEffect(() => {
  setCurrentTime(new Date());

  const id = setInterval(() => {
    setCurrentTime(new Date());
  }, 1000);

  return () => clearInterval(id);
}, []);
  const overallHealth = getOverallHealth(health);
 const timeStr = currentTime
  ? currentTime.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    })
  : '—';

const dateStr = currentTime
  ? currentTime.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    })
  : '—';

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-nexus-bg text-nexus-text">
      <aside className="flex w-64 flex-shrink-0 flex-col border-r border-nexus-border bg-nexus-panel">
        <div className="flex items-center gap-3 border-b border-nexus-border px-5 py-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-nexus-accent/20 text-xl">
            ⚡
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-wide text-white">NEXUS</h1>
            <p className="text-xs text-nexus-muted">Operator Console</p>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto p-3">
          <ul className="space-y-1">
            {navLinks.map((link) => {
              const isActive = pathname === link.href;
              return (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                      isActive
                        ? 'bg-nexus-accent/20 text-white'
                        : 'text-nexus-text hover:bg-nexus-border/50 hover:text-white'
                    }`}
                  >
                    <span className="text-base">{link.icon}</span>
                    <span>{link.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="border-t border-nexus-border p-4">
          <div className="flex items-center gap-2">
            <div className="h-2 w-2 rounded-full bg-status-healthy animate-pulse" />
            <span className="text-xs text-nexus-muted">System Connected</span>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 flex-shrink-0 items-center justify-between border-b border-nexus-border bg-nexus-panel px-6">
          <div className="flex items-center gap-4">
            <h2 className="text-sm font-semibold text-white">
              {navLinks.find((l) => l.href === pathname)?.label || 'NEXUS'}
            </h2>
          </div>

          <div className="flex items-center gap-6">
            <div className="flex items-center gap-2 text-sm">
              {health && (
                <>
                  <StatusBadge status={health.liveness} type="health" />
                  <StatusBadge status={health.readiness} type="health" />
                  <StatusBadge status={health.behavioral} type="health" />
                </>
              )}
              <div className="ml-2 flex items-center gap-2 rounded-md border border-nexus-border px-3 py-1.5">
                <span
                  className={`h-2 w-2 rounded-full ${
                    overallHealth === 'HEALTHY'
                      ? 'bg-status-healthy'
                      : overallHealth === 'DEGRADED'
                      ? 'bg-status-degraded'
                      : overallHealth === 'FAILED'
                      ? 'bg-status-failed'
                      : 'bg-gray-500'
                  }`}
                />
                <span className="text-xs font-medium">{overallHealth}</span>
              </div>
            </div>

            <div className="text-right">
              <div className="font-mono text-sm font-semibold text-white">{timeStr}</div>
              <div className="text-xs text-nexus-muted">{dateStr}</div>
            </div>
          </div>
        </header>

        <main className="flex-1 overflow-auto">{children}</main>
      </div>
    </div>
  );
}
