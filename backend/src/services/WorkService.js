const config = require('../config');
const { newWorkId } = require('../utils/ids');
const { nowMs } = require('../utils/time');
const { WORK_STATES, WORKER_STATES, isValidWorkTransition, isTerminalWorkStatus } = require('../utils/state');
const { deterministicOutcomeHash } = require('../utils/crypto');
const AuditLog = require('../events/AuditLog');
const WorkRepo = require('../repositories/WorkRepo');
const WorkerRepo = require('../repositories/WorkerRepo');
const AttemptRepo = require('../repositories/AttemptRepo');
const ProcessedWorkRepo = require('../repositories/ProcessedWorkRepo');
const ReleaseRepo = require('../repositories/ReleaseRepo');
const MetricsRepo = require('../repositories/MetricsRepo');
const { floorToBucket } = require('../utils/time');

class WorkService {
  constructor() {
    this.workRepo = new WorkRepo();
    this.workerRepo = new WorkerRepo();
    this.attemptRepo = new AttemptRepo();
    this.processedRepo = new ProcessedWorkRepo();
    this.releaseRepo = new ReleaseRepo();
    this.metricsRepo = new MetricsRepo();
  }

  acceptWork({ idempotency_key, type, payload, max_attempts }) {
    if (!type) throw new Error('work type required');
    if (payload === undefined || payload === null) throw new Error('work payload required');
    const ik = idempotency_key || newWorkId();

    const existing = this.workRepo.getByIdempotencyKey(ik);
    if (existing) {
      AuditLog.record({
        event_type: AuditLog.TYPES.WORK_DUPLICATE_DETECTED, entity_type: 'WORK', entity_id: existing.id,
        severity: AuditLog.SEVERITY.INFO,
        reason: `Duplicate submission with idempotency_key=${ik}`,
        details: { original_work_id: existing.id, original_status: existing.status },
      });
      return { work: existing, duplicated: true, idempotent_replay: existing.status === WORK_STATES.COMPLETED };
    }

    const id = newWorkId();
    const max = Number.isFinite(max_attempts) ? max_attempts : config.retry.maxAttempts;
    const activeRelease = this.releaseRepo.getActive();

    const db = require('../db').getDb();
    const work = db.transaction(() => {
      this.workRepo.insert({ id, idempotency_key: ik, type, payload, max_attempts: max, release_version: activeRelease?.version || null });
      return this.workRepo.getById(id);
    })();

    AuditLog.record({
      event_type: AuditLog.TYPES.WORK_ACCEPTED, entity_type: 'WORK', entity_id: id,
      severity: AuditLog.SEVERITY.INFO,
      reason: 'Accepted via API',
      details: { type, idempotency_key: ik, max_attempts: max, release_version: activeRelease?.version || null },
      release_id: activeRelease?.id || null,
    });

    this.metricsRepo.upsertBucket(floorToBucket(nowMs(), config.metrics.bucketMs), { jobs_accepted: 1 });

    return { work, duplicated: false, idempotent_replay: false };
  }

  startProcessing(workId, workerId) {
    const work = this.workRepo.getById(workId);
    if (!work) throw new Error('work not found');
    const worker = this.workerRepo.getById(workerId);
    if (!worker) throw new Error('worker not found');
    if (isTerminalWorkStatus(work.status)) {
      throw new Error(`Invalid start: work already ${work.status}`);
    }
    if (!isValidWorkTransition(work.status, WORK_STATES.PROCESSING)) {
      AuditLog.record({
        event_type: AuditLog.TYPES.INVALID_TRANSITION, entity_type: 'WORK', entity_id: workId,
        severity: AuditLog.SEVERITY.WARN,
        reason: `Attempted transition ${work.status} -> PROCESSING rejected`,
      });
      throw new Error(`invalid work transition ${work.status} -> PROCESSING`);
    }

    const db = require('../db').getDb();
    const { attemptId } = db.transaction(() => {
      this.workRepo.assign(workId, workerId, WORK_STATES.PROCESSING);
      this.workerRepo.setCurrentWork(workerId, workId);
      const attempt = this.attemptRepo.insert({ work_id: workId, worker_id: workerId, attempt_num: work.attempts + 1, started_at: nowMs() });
      return { attemptId: attempt.lastInsertRowid };
    })();

    AuditLog.record({
      event_type: AuditLog.TYPES.WORK_STARTED, entity_type: 'WORK', entity_id: workId,
      severity: AuditLog.SEVERITY.INFO,
      reason: `Assigned to ${workerId} (attempt ${work.attempts + 1}/${work.max_attempts})`,
      details: { attempt_num: work.attempts + 1 }, worker_id: workerId,
    });
    return { attemptId, attempt_num: work.attempts + 1 };
  }

  completeWork(workId, workerId, result, durationMs = null) {
    const work = this.workRepo.getById(workId);
    if (!work) throw new Error('work not found');
    if (work.status === WORK_STATES.COMPLETED) {
      const processed = this.processedRepo.getByWorkId(workId);
      return { work, already_completed: true, idempotent_replay: true, cached_result: processed ? JSON.parse(processed.result_json) : null };
    }
    if (work.status === WORK_STATES.DEAD) throw new Error('work is DEAD, cannot complete');
    if (work.assigned_to && work.assigned_to !== workerId) {
      AuditLog.record({
        event_type: AuditLog.TYPES.INVALID_TRANSITION, entity_type: 'WORK', entity_id: workId,
        severity: AuditLog.SEVERITY.WARN,
        reason: `Complete from worker ${workerId} but assigned to ${work.assigned_to}`,
      });
    }

    const outcomeHash = deterministicOutcomeHash(workId, result);

    const db = require('../db').getDb();
    const out = db.transaction(() => {
      this.processedRepo.insert({ work_id: workId, worker_id: workerId, outcome_hash: outcomeHash, result_json: result });
      this.workRepo.updateStatus(workId, WORK_STATES.COMPLETED, { outcome: result, processed_by: workerId });
      this.attemptRepo.finalize(this._lastAttemptId(workId), { outcome: 'SUCCESS', duration_ms: durationMs });
      this.workerRepo.updateStatus(workerId, WORKER_STATES.READY, {
        current_work_id: null, bump_success: true, consecutive_reset: true, health_reason: null,
      });
      return this.workRepo.getById(workId);
    })();

    AuditLog.record({
      event_type: AuditLog.TYPES.WORK_COMPLETED, entity_type: 'WORK', entity_id: workId,
      severity: AuditLog.SEVERITY.INFO,
      reason: 'Worker reported success',
      details: { attempt_num: work.attempts, duration_ms: durationMs }, worker_id: workerId,
    });
    this.metricsRepo.upsertBucket(floorToBucket(nowMs(), config.metrics.bucketMs), { jobs_completed: 1 });
    return { work: out, already_completed: false, idempotent_replay: false };
  }

  failWork(workId, workerId, error, outcome = 'FAILURE', durationMs = null) {
    const work = this.workRepo.getById(workId);
    if (!work) throw new Error('work not found');
    if (isTerminalWorkStatus(work.status)) throw new Error(`work already terminal: ${work.status}`);

    const attempts = work.attempts;
    const max = work.max_attempts;
    const nextAttempt = attempts + 1;
    const reachedMax = attempts >= max;

    const db = require('../db').getDb();
    let scheduled_at = null; let nextStatus; let retryDelay = null;
    if (reachedMax) {
      nextStatus = WORK_STATES.DEAD;
    } else {
      nextStatus = WORK_STATES.RETRYING;
      const base = config.retry.baseDelayMs;
      const raw = base * Math.pow(2, Math.max(0, attempts));
      const capped = Math.min(raw, config.retry.maxDelayMs);
      const jitter = capped * config.retry.jitterPct * (Math.random() * 2 - 1);
      retryDelay = Math.max(50, Math.floor(capped + jitter));
      scheduled_at = nowMs() + retryDelay;
    }

    const out = db.transaction(() => {
      this.attemptRepo.finalize(this._lastAttemptId(workId), { outcome, error_msg: String(error).slice(0, 1000), duration_ms: durationMs });
      this.workRepo.updateStatus(workId, nextStatus, { scheduled_at, last_error: String(error).slice(0, 1000) });
      this.workerRepo.updateStatus(workerId, WORKER_STATES.READY, {
        current_work_id: null, bump_failed: true, consecutive_increment: true,
        health_reason: `Last processing failed: ${String(error).slice(0, 200)}`,
      });
      const w = this.workerRepo.getById(workerId);
      if (w.consecutive_failures >= config.worker.consecutiveFailuresQuarantine) {
        this.workerRepo.setQuarantine(workerId, `${w.consecutive_failures} consecutive failures → quarantine`);
        AuditLog.record({
          event_type: AuditLog.TYPES.WORKER_QUARANTINED, entity_type: 'WORKER', entity_id: workerId,
          severity: AuditLog.SEVERITY.ERROR, worker_id: workerId,
          reason: `${w.consecutive_failures} consecutive processing failures`,
          details: { consecutive_failures: w.consecutive_failures, threshold: config.worker.consecutiveFailuresQuarantine },
        });
      } else if (w.consecutive_failures >= config.worker.consecutiveFailuresDegraded) {
        this.workerRepo.updateStatus(workerId, WORKER_STATES.DEGRADED, { health_reason: `${w.consecutive_failures} consecutive failures` });
        AuditLog.record({
          event_type: AuditLog.TYPES.WORKER_DEGRADED, entity_type: 'WORKER', entity_id: workerId,
          severity: AuditLog.SEVERITY.WARN, worker_id: workerId,
          reason: `${w.consecutive_failures} consecutive processing failures`,
          details: { consecutive_failures: w.consecutive_failures },
        });
      }
      return { work: this.workRepo.getById(workId), workerAfter: this.workerRepo.getById(workerId) };
    })();

    AuditLog.record({
      event_type: AuditLog.TYPES.WORK_FAILED, entity_type: 'WORK', entity_id: workId,
      severity: reachedMax ? AuditLog.SEVERITY.CRITICAL : AuditLog.SEVERITY.WARN,
      reason: `${outcome} from worker: ${String(error).slice(0, 200)}`,
      details: { attempt: attempts, of_max: max, next_attempt: nextAttempt, reached_max: reachedMax, retry_delay_ms: retryDelay, scheduled_at },
      worker_id: workerId, release_id: null,
    });
    this.metricsRepo.upsertBucket(floorToBucket(nowMs(), config.metrics.bucketMs), { jobs_failed: 1, worker_failures: outcome === 'CRASH' ? 1 : 0 });

    if (nextStatus === WORK_STATES.RETRYING) {
      AuditLog.record({
        event_type: AuditLog.TYPES.RETRY_SCHEDULED, entity_type: 'WORK', entity_id: workId,
        severity: AuditLog.SEVERITY.INFO,
        reason: `${attempts}/${max} attempts used; scheduling retry`,
        details: { retry_delay_ms: retryDelay, scheduled_at, attempt: nextAttempt }, worker_id: workerId,
      });
      this.metricsRepo.upsertBucket(floorToBucket(nowMs(), config.metrics.bucketMs), { retries_scheduled: 1 });
    } else if (nextStatus === WORK_STATES.DEAD) {
      AuditLog.record({
        event_type: AuditLog.TYPES.WORK_DEAD, entity_type: 'WORK', entity_id: workId,
        severity: AuditLog.SEVERITY.CRITICAL,
        reason: `Max attempts (${max}) reached → DEAD/QUARANTINED`,
        details: { attempts: max, last_error: String(error).slice(0, 200) }, worker_id: workerId,
      });
      this.metricsRepo.upsertBucket(floorToBucket(nowMs(), config.metrics.bucketMs), { jobs_dead: 1 });
    }
    return {
      work: out.work,
      next_status: nextStatus,
      scheduled_at,
      retry_delay_ms: retryDelay,
      attempts_used: attempts,
      max_attempts: max,
    };
  }

  _lastAttemptId(workId) {
    const r = this.attemptRepo.lastAttemptForWork(workId);
    return r?.id || null;
  }

  getWork(id) {
    const w = this.workRepo.getById(id);
    if (!w) return null;
    return {
      item: w,
      attempts: this.attemptRepo.forWork(id),
      events: AuditLog.forEntity('WORK', id, 50),
      processed: this.processedRepo.getByWorkId(id),
    };
  }

  summary() {
    const byStatus = this.workRepo.countByStatus();
    const oldest = this.workRepo.oldestPendingCreated();
    return {
      by_status: byStatus,
      total: Object.values(byStatus).reduce((a, b) => a + b, 0),
      oldest_pending_created_at: oldest,
      oldest_pending_age_ms: oldest ? nowMs() - oldest : null,
    };
  }
}

module.exports = WorkService;
