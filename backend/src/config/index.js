require('dotenv').config();

function envInt(name, fallback) {
  const v = process.env[name];
  if (v === undefined || v === '') return fallback;
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : fallback;
}

module.exports = {
  port: envInt('PORT', 4000),
  dbPath: process.env.DB_PATH || './data/nexus.db',
  worker: {
    count: envInt('WORKER_COUNT', 3),
    heartbeatMs: envInt('WORKER_HEARTBEAT_MS', 2000),
    processTimeMs: envInt('WORKER_PROCESS_TIME_MS', 500),
    consecutiveFailuresDegraded: 3,
    consecutiveFailuresQuarantine: 5,
    heartbeatTimeoutMs: 10000,
  },
  retry: {
    baseDelayMs: envInt('RETRY_BASE_DELAY_MS', 2000),
    maxDelayMs: envInt('RETRY_MAX_DELAY_MS', 60000),
    maxAttempts: envInt('RETRY_MAX_ATTEMPTS', 5),
    jitterPct: 0.2,
  },
  scheduler: {
    pollMs: envInt('SCHEDULER_POLL_MS', 500),
    batchSize: 10,
  },
  metrics: {
    bucketMs: envInt('METRICS_BUCKET_MS', 60000),
  },
  incident: {
    pollMs: envInt('INCIDENT_POLL_MS', 30000),
    baselineWindowBuckets: 5,
    failureRateMultiplierThreshold: 2.0,
  },
  cache: {
    defaultStaleSec: envInt('CACHE_DEFAULT_STALE_SEC', 30),
  },
  recovery: {
    initialRate: envInt('RECOVERY_INITIAL_RATE', 10),
    maxRate: envInt('RECOVERY_MAX_RATE', 30),
    rampIntervalMs: envInt('RECOVERY_RAMP_INTERVAL_MS', 300000),
  },
};
