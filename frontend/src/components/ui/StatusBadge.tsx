'use client';

type StatusBadgeType = 'work' | 'worker' | 'release' | 'severity' | 'health';

interface StatusBadgeProps {
  status: string;
  type?: StatusBadgeType;
}

const STATUS_COLORS: Record<StatusBadgeType, Record<string, string>> = {
  work: {
    PENDING: 'bg-gray-500/20 text-gray-400 border-gray-500/30',
    PROCESSING: 'bg-blue-500/20 text-blue-400 border-blue-500/30',
    RETRYING: 'bg-amber-500/20 text-amber-400 border-amber-500/30',
    COMPLETED: 'bg-green-500/20 text-green-400 border-green-500/30',
    DEAD: 'bg-red-500/20 text-red-400 border-red-500/30',
  },
  worker: {
    READY: 'bg-green-500/20 text-green-400 border-green-500/30',
    BUSY: 'bg-blue-500/20 text-blue-400 border-blue-500/30',
    DEGRADED: 'bg-amber-500/20 text-amber-400 border-amber-500/30',
    FAILED: 'bg-red-500/20 text-red-400 border-red-500/30',
    QUARANTINED: 'bg-purple-500/20 text-purple-400 border-purple-500/30',
    STOPPED: 'bg-gray-500/20 text-gray-400 border-gray-500/30',
    STARTING: 'bg-gray-500/20 text-gray-400 border-gray-500/30',
  },
  release: {
    ACTIVE: 'bg-green-500/20 text-green-400 border-green-500/30',
    DRAFT: 'bg-gray-500/20 text-gray-400 border-gray-500/30',
    DEPLOYING: 'bg-blue-500/20 text-blue-400 border-blue-500/30',
    ROLLED_BACK: 'bg-gray-500/20 text-gray-400 border-gray-500/30',
    FAILED: 'bg-red-500/20 text-red-400 border-red-500/30',
    BAD: 'bg-red-500/20 text-red-400 border-red-500/30',
  },
  severity: {
    INFO: 'bg-gray-500/20 text-gray-400 border-gray-500/30',
    WARN: 'bg-amber-500/20 text-amber-400 border-amber-500/30',
    ERROR: 'bg-red-500/20 text-red-400 border-red-500/30',
    CRITICAL: 'bg-red-500/20 text-red-400 border-red-500/30',
    DEBUG: 'bg-gray-500/20 text-gray-400 border-gray-500/30',
  },
  health: {
    HEALTHY: 'bg-green-500/20 text-green-400 border-green-500/30',
    OK: 'bg-green-500/20 text-green-400 border-green-500/30',
    DEGRADED: 'bg-amber-500/20 text-amber-400 border-amber-500/30',
    FAILED: 'bg-red-500/20 text-red-400 border-red-500/30',
    UNAVAILABLE: 'bg-gray-500/20 text-gray-400 border-gray-500/30',
  },
};

const DEFAULT_COLOR = 'bg-gray-500/20 text-gray-400 border-gray-500/30';

export default function StatusBadge({ status, type = 'work' }: StatusBadgeProps) {
  const upperStatus = String(status ?? "UNKNOWN").toUpperCase();
  const colorClass = STATUS_COLORS[type][upperStatus] || DEFAULT_COLOR;

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wider ${colorClass}`}
    >
      <span className="mr-1.5 h-1.5 w-1.5 rounded-full bg-current opacity-70" />
      {status}
    </span>
  );
}
