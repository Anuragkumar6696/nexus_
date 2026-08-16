const config = require('../config');
const { nowMs } = require('../utils/time');
const { WORKER_STATES, WORK_STATES } = require('../utils/state');
const WorkerRepo = require('../repositories/WorkerRepo');
const WorkRepo = require('../repositories/WorkRepo');
const AuditLog = require('../events/AuditLog');

class RecoveryService {
  constructor() {
    this.workerRepo = new WorkerRepo();
    this.workRepo = new WorkRepo();
  }

  runBootRecovery({ workerRuntime } = {}) {
    const startedAt = nowMs();
    const events = [];

    AuditLog.record({
      event_type: AuditLog.TYPES.SYSTEM_STARTED, entity_type: 'SYSTEM', entity_id: 'nexus',
      severity: AuditLog.SEVERITY.INFO,
      reason: 'Backend process starting; beginning boot recovery scan.',
    });

    const hbCutoff = startedAt - config.worker.heartbeatTimeoutMs;
    const timedOutWorkers = this.workerRepo.listTimedOut(hbCutoff);
    const reassignedWorkerIds = [];
    for (const w of timedOutWorkers) {
      reassignedWorkerIds.push(w.id);
      const reason = w.last_heartbeat
        ? `Heartbeat timed out (last: ${w.last_heartbeat}, age: ${startedAt - w.last_heartbeat}ms) on backend restart`
        : 'Worker never heartbeated before backend restart';
      this.workerRepo.updateStatus(w.id, WORKER_STATES.FAILED, {
        health_reason: reason, current_work_id: null,
      });
      AuditLog.record({
        event_type: AuditLog.TYPES.WORKER_FAILED, entity_type: 'WORKER', entity_id: w.id,
        severity: AuditLog.SEVERITY.ERROR, worker_id: w.id,
        reason: 'Boot recovery: worker heartbeat stale/missing',
        details: { last_heartbeat: w.last_heartbeat, age_ms: w.last_heartbeat ? startedAt - w.last_heartbeat : null },
      });
      events.push({ type: 'worker_failed', worker_id: w.id });
    }

    if (reassignedWorkerIds.length > 0) {
      const reschedAt = startedAt + 500 + Math.floor(Math.random() * 1500);
      const info = this.workRepo.resetInFlightToRetryable(reassignedWorkerIds, reschedAt);
      AuditLog.record({
        event_type: AuditLog.TYPES.RECOVERY_STARTED, entity_type: 'SYSTEM', entity_id: 'boot-recovery',
        severity: AuditLog.SEVERITY.INFO,
        reason: 'Backend restart recovered in-flight work to RETRYING',
        details: { rows_updated: info?.changes || 0, scheduled_at: reschedAt, reassigned_workers: reassignedWorkerIds },
      });
      events.push({ type: 'work_reset_retriable', count: info?.changes || 0 });
    }

    const leftoverInfo = this.workRepo.resetAllInFlightToRetryable(startedAt + 200 + Math.floor(Math.random() * 800));
    if (leftoverInfo?.changes > 0) {
      AuditLog.record({
        event_type: AuditLog.TYPES.RECOVERY_STARTED, entity_type: 'SYSTEM', entity_id: 'boot-recovery-leftover',
        severity: AuditLog.SEVERITY.INFO,
        reason: 'Caught leftover PROCESSING work on boot (in-memory runtime destroyed); moved to RETRYING',
        details: { rows_updated: leftoverInfo.changes },
      });
      events.push({ type: 'work_leftover_reset', count: leftoverInfo.changes });
    }

    const counts = this.workRepo.countByStatus();
    AuditLog.record({
      event_type: AuditLog.TYPES.SYSTEM_RECOVERED, entity_type: 'SYSTEM', entity_id: 'nexus',
      severity: AuditLog.SEVERITY.INFO,
      reason: 'Boot recovery complete; runtime rebuilt from persistent state',
      details: {
        work_counts: counts,
        timed_out_workers: timedOutWorkers.length,
        recovery_duration_ms: nowMs() - startedAt,
      },
    });
    events.push({ type: 'complete', duration_ms: nowMs() - startedAt });

    if (workerRuntime) {
      for (const w of timedOutWorkers) {
        try { workerRuntime.restart(w.id); } catch (_) {}
      }
    }
    return { started_at: startedAt, events, work_counts: counts, duration_ms: nowMs() - startedAt };
  }
}

module.exports = RecoveryService;
