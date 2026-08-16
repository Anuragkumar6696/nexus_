const config = require('../config');
const { nowMs, floorToBucket } = require('../utils/time');
const MetricsRepo = require('../repositories/MetricsRepo');
const WorkRepo = require('../repositories/WorkRepo');
const WorkerRepo = require('../repositories/WorkerRepo');
const ReleaseRepo = require('../repositories/ReleaseRepo');

class MetricsService {
  constructor() {
    this.metricsRepo = new MetricsRepo();
    this.workRepo = new WorkRepo();
    this.workerRepo = new WorkerRepo();
    this.releaseRepo = new ReleaseRepo();
    this._timer = null;
  }
  start() {
    if (this._timer) return;
    this._timer = setInterval(() => this.snapshot(), config.metrics.bucketMs);
  }
  stop() { if (this._timer) { clearInterval(this._timer); this._timer = null; } }

  snapshot() {
    const bucket = floorToBucket(nowMs(), config.metrics.bucketMs);
    const byStatus = this.workRepo.countByStatus();
    const oldest = this.workRepo.oldestPendingCreated();
    const queueDepth = byStatus.PENDING + byStatus.PROCESSING + byStatus.RETRYING;
    const backlogAgeMax = oldest ? nowMs() - oldest : 0;
    this.metricsRepo.upsertBucket(bucket, { queue_depth: queueDepth, backlog_age_max_ms: backlogAgeMax });
    return { bucket_start: bucket, queue_depth: queueDepth, backlog_age_max_ms: backlogAgeMax };
  }

  live(scheduler) {
    const work = this.workRepo.countByStatus();
    const oldest = this.workRepo.oldestPendingCreated();
    const workers = this.workerRepo.counters();
    const active = this.releaseRepo.getActive();
    const recent = this.metricsRepo.recentBuckets(5).reverse();
    const completedRecent = recent.reduce((s, b) => s + b.jobs_completed, 0);
    const failedRecent = recent.reduce((s, b) => s + b.jobs_failed, 0);
    const acceptedRecent = recent.reduce((s, b) => s + b.jobs_accepted, 0);
    const retriesRecent = recent.reduce((s, b) => s + b.retries_scheduled, 0);
    const windowMs = recent.length * config.metrics.bucketMs;
    const windowSec = Math.max(1, windowMs / 1000);
    return {
      work,
      workers,
      active_release: active ? { id: active.id, version: active.version, deployed_at: active.deployed_at } : null,
      queue: {
        depth: work.PENDING + work.PROCESSING + work.RETRYING,
        oldest_pending_created_at: oldest,
        oldest_pending_age_ms: oldest ? nowMs() - oldest : 0,
      },
      rates: {
        accepted_per_sec: +(acceptedRecent / windowSec).toFixed(3),
        completed_per_sec: +(completedRecent / windowSec).toFixed(3),
        failed_per_sec: +(failedRecent / windowSec).toFixed(3),
        retry_rate_per_sec: +(retriesRecent / windowSec).toFixed(3),
        window_buckets: recent.length,
      },
      recovery: scheduler ? {
        active: scheduler.recoveryState.active,
        current_rate_per_sec: scheduler.recoveryState.ratePerSec,
        max_rate_per_sec: scheduler.recoveryState.maxRate,
        tokens: scheduler.recoveryState.tokens,
      } : null,
      recent_buckets: recent,
    };
  }
}

module.exports = MetricsService;
