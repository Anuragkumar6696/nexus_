const config = require('../config');
const { nowMs } = require('../utils/time');
const { WORK_STATES, WORKER_STATES, isValidWorkerTransition } = require('../utils/state');
const WorkRepo = require('../repositories/WorkRepo');
const WorkerRepo = require('../repositories/WorkerRepo');
const AuditLog = require('../events/AuditLog');
const WorkService = require('./WorkService');

class RetryScheduler {
  constructor(opts = {}) {
    this.workRepo = opts.workRepo || new WorkRepo();
    this.workerRepo = opts.workerRepo || new WorkerRepo();
    this.workService = opts.workService || new WorkService();
    this.pollMs = config.scheduler.pollMs;
    this.batchSize = config.scheduler.batchSize;
    this._timer = null;
    this._recoveryTokenBucket = {
      tokens: 0,
      ratePerSec: config.recovery.initialRate,
      maxRate: config.recovery.maxRate,
      rampIntervalMs: config.recovery.rampIntervalMs,
      lastRampAt: nowMs(),
      lastTickAt: nowMs(),
      active: false,
    };
  }

  get recoveryState() {
    return { ...this._recoveryTokenBucket };
  }

  setRecoveryRate(perSec) {
    this._recoveryTokenBucket.ratePerSec = Math.max(1, Math.min(this._recoveryTokenBucket.maxRate, perSec));
  }

  start() {
    if (this._timer) return;
    this._timer = setInterval(() => this.tick(), this.pollMs);
  }

  stop() {
    if (this._timer) { clearInterval(this._timer); this._timer = null; }
  }

  _tickBucket() {
    const now = nowMs();
    const b = this._recoveryTokenBucket;
    const elapsedSec = Math.max(0, (now - b.lastTickAt) / 1000);
    b.lastTickAt = now;
    b.tokens += elapsedSec * b.ratePerSec;
    const cap = b.ratePerSec * 2;
    if (b.tokens > cap) b.tokens = cap;
    if (b.active && now - b.lastRampAt > b.rampIntervalMs && b.ratePerSec < b.maxRate) {
      const next = Math.min(b.maxRate, b.ratePerSec + 10);
      AuditLog.record({
        event_type: AuditLog.TYPES.RECOVERY_STARTED, entity_type: 'SYSTEM', entity_id: 'recovery',
        severity: AuditLog.SEVERITY.INFO,
        reason: `Ramping backlog recovery rate: ${b.ratePerSec} -> ${next} jobs/sec`,
        details: { ratePerSec: next, maxRate: b.maxRate },
      });
      b.ratePerSec = next;
      b.lastRampAt = now;
    }
  }

  tick() {
    this._tickBucket();
    const b = this._recoveryTokenBucket;
    const now = nowMs();
    const pendingSummary = this.workRepo.countByStatus();
    const backlog = pendingSummary.PENDING + pendingSummary.RETRYING;
    const wasActive = b.active;
    b.active = backlog > 0;
    if (b.active && !wasActive) {
      AuditLog.record({
        event_type: AuditLog.TYPES.RECOVERY_STARTED, entity_type: 'SYSTEM', entity_id: 'recovery',
        severity: AuditLog.SEVERITY.INFO,
        reason: `Backlog detected: ${backlog} pending/retry jobs.`,
        details: { starting_rate: b.ratePerSec },
      });
    }
    if (!b.active && wasActive) {
      AuditLog.record({
        event_type: AuditLog.TYPES.RECOVERY_STOPPED, entity_type: 'SYSTEM', entity_id: 'recovery',
        severity: AuditLog.SEVERITY.INFO,
        reason: 'Backlog drained.',
      });
    }

    const due = this.workRepo.dequeueDue(now, this.batchSize);
    if (due.length === 0) return;

    const workers = this.workerRepo.listReady().filter(w => {
      if (w.status === WORKER_STATES.QUARANTINED || w.status === WORKER_STATES.STOPPED || w.status === WORKER_STATES.FAILED) return false;
      if (w.current_work_id) return false;
      return true;
    });
    if (workers.length === 0) return;

    const db = require('../db').getDb();
    let assigned = 0;
    for (const work of due) {
      if (assigned >= Math.floor(b.tokens)) break;
      const worker = this._pickWorker(workers, work);
      if (!worker) break;
      try {
        db.transaction(() => {
          this.workService.startProcessing(work.id, worker.id);
        })();
        worker.current_work_id = work.id;
        assigned++;
      } catch (err) {
        AuditLog.record({
          event_type: AuditLog.TYPES.INVALID_TRANSITION, entity_type: 'WORK', entity_id: work.id,
          severity: AuditLog.SEVERITY.WARN,
          reason: `Scheduler assignment failed: ${err.message}`,
        });
      }
    }
    if (assigned > 0) b.tokens -= assigned;
    return { assigned, scanned: due.length };
  }

  _pickWorker(workers, _work) {
    const free = workers.filter(w => !w.current_work_id);
    if (free.length === 0) return null;
    free.sort((a, b) => (a.consecutive_failures || 0) - (b.consecutive_failures || 0) || (b.successful_jobs || 0) - (a.successful_jobs || 0));
    return free[0];
  }
}

module.exports = RetryScheduler;
