import { ReactNode } from 'react';

type MetricStatus = 'good' | 'bad' | 'neutral';

interface MetricCardProps {
  label: string;
  value: string | number;
  subtext?: string;
  trend?: string;
  icon?: ReactNode;
  status?: MetricStatus;
}

const statusColorMap: Record<MetricStatus, string> = {
  good: 'text-green-400',
  bad: 'text-red-400',
  neutral: 'text-nexus-text',
};

export default function MetricCard({
  label,
  value,
  subtext,
  trend,
  icon,
  status = 'neutral',
}: MetricCardProps) {
  return (
    <div className="rounded-lg border border-nexus-border bg-nexus-panel p-5">
      <div className="flex items-start justify-between">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium uppercase tracking-wider text-nexus-muted">
            {label}
          </p>
          <p
            className={`mt-2 text-3xl font-bold tracking-tight ${statusColorMap[status]}`}
          >
            {value}
          </p>
        </div>
        {icon && (
          <div className="ml-4 flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg bg-nexus-border/50 text-lg">
            {icon}
          </div>
        )}
      </div>

      {(subtext || trend) && (
        <div className="mt-3 flex items-center gap-3">
          {subtext && (
            <p className="text-sm text-nexus-muted">{subtext}</p>
          )}
          {trend && (
            <span
              className={`text-xs font-semibold ${
                trend.startsWith('+')
                  ? 'text-green-400'
                  : trend.startsWith('-')
                  ? 'text-red-400'
                  : 'text-nexus-muted'
              }`}
            >
              {trend}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
