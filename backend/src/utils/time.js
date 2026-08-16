function nowMs() {
  return Date.now();
}
function nowSec() {
  return Math.floor(Date.now() / 1000);
}
function floorToBucket(ms, bucketMs) {
  return Math.floor(ms / bucketMs) * bucketMs;
}
function formatDuration(ms) {
  if (!Number.isFinite(ms)) return 'n/a';
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${m}m${s}s`;
}
function ageMs(sinceMs) {
  return sinceMs ? Math.max(0, Date.now() - sinceMs) : null;
}
module.exports = { nowMs, nowSec, floorToBucket, formatDuration, ageMs };
