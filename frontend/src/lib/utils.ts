export function formatTime(ms: number | null | undefined): string {
  if (ms == null) return '—';
  const date = new Date(ms);
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export function formatDuration(ms: number | null | undefined): string {
  if (ms == null) return '—';
  const totalSeconds = Math.floor(ms / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const millis = Math.floor(ms % 1000);

  if (days > 0) {
    return `${days}d ${hours}h ${minutes}m ${seconds}s`;
  }
  if (hours > 0) {
    return `${hours}h ${minutes}m ${seconds}s`;
  }
  if (minutes > 0) {
    return `${minutes}m ${seconds}s`;
  }
  if (seconds >= 1) {
    return `${seconds}.${String(millis).padStart(3, '0').slice(0, 1)}s`;
  }
  return `${millis}ms`;
}

export function formatDate(ms: number | null | undefined): string {
  if (ms == null) return '—';
  const date = new Date(ms);
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}
export function formatNumber(
  value: number | null | undefined
): string {
  if (value == null) return "—";

  return new Intl.NumberFormat("en-IN").format(value);
}
export function truncate(
  value: string | null | undefined,
  maxLength: number
): string {
  if (!value) return "—";

  if (value.length <= maxLength) {
    return value;
  }

  return value.slice(0, maxLength) + "...";
}
