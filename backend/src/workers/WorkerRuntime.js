const config = require('../config');
const { nowMs } = require('../utils/time');
const { WORKER_STATES, isValidWorkerTransition } = require('../utils/state');
const WorkerRepo = require('../repositories/WorkerRepo');
const WorkRepo = require('../repositories/WorkRepo');
const AuditLog = require('../events/AuditLog');
const WorkService = require('../services/WorkService');
const InjectionRepo = require('../repositories/InjectionRepo');

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

class WorkerRuntime {
  constructor() {
    this.workerRepo = new WorkerRepo();
    this.workRepo = new WorkRepo();
    this.workService = new WorkService();
    this.injectionRepo = new InjectionRepo();
    this.workers = new Map();
    this._heartbeatTimer = null;
    this._stopped = false;
  }

  start(count = config.worker.count) {
    this._stopped = false;
    for (let i = 1; i <= count; i++) {
      this.register(`worker-${i}`);
    }
    this._heartbeatTimer = setInterval(() => this._publishHeartbeats(), config.worker.heartbeatMs);
    return [...this.workers.keys()];
  }

  stop() {
    this._stopped = true;
    if (this._heartbeatTimer) { clearInterval(this._heartbeatTimer); this._heartbeatTimer = null; }
    for (const id of this.workers.keys()) this._markStopped(id);
  }

  register(id) {
    const worker = this.workerRepo.upsert(id);
    this.workers.set(id, { id, processHandle: null, processing: false });
    this.workerRepo.updateStatus(id, WORKER_STATES.STARTING, { restart_count_inc: false });
    this.workerRepo.heartbeat(id);
    this._transition(id, WORKER_STATES.READY, `Worker ${id} initialized and ready`);
    AuditLog.record({
      event_type: AuditLog.TYPES.WORKER_STARTED, entity_type: 'WORKER', entity_id: id,
      severity: AuditLog.SEVERITY.INFO, worker_id: id, reason: 'Worker runtime registered worker',
    });
    this._spawnLoop(id);
    return worker;
  }

  restart(id) {
    const exists = this.workerRepo.getById(id);
    if (!exists) throw new Error('worker not found');
    this._transition(id, WORKER_STATES.STARTING, 'Restart requested');
    AuditLog.record({
      event_type: AuditLog.TYPES.WORKER_RESTARTED, entity_type: 'WORKER', entity_id: id,
      severity: AuditLog.SEVERITY.INFO, worker_id: id,
      reason: 'Restart operator action',
      details: { prior_restart_count: exists.restart_count },
    });
    this.workerRepo.updateStatus(id, WORKER_STATES.STARTING, { restart_count_inc: true, current_work_id: null, consecutive_reset: true, health_reason: 'Restarted' });
    this.workerRepo.setCrashMode(id, false);
    this.workerRepo.setSlowMode(id, false);
    this._transition(id, WORKER_STATES.READY, 'Restart complete → READY');
    if (!this.workers.has(id)) { this.workers.set(id, { id, processHandle: null, processing: false }); this._spawnLoop(id); }
    return this.workerRepo.getById(id);
  }

  quarantine(id, reason = 'Operator quarantine') {
    this.workerRepo.setQuarantine(id, reason);
    AuditLog.record({
      event_type: AuditLog.TYPES.WORKER_QUARANTINED, entity_type: 'WORKER', entity_id: id,
      severity: AuditLog.SEVERITY.ERROR, worker_id: id, reason,
    });
    return this.workerRepo.getById(id);
  }

  stopWorker(id) {
    this._transition(id, WORKER_STATES.STOPPED, 'Operator stop');
    AuditLog.record({
      event_type: AuditLog.TYPES.WORKER_STOPPED, entity_type: 'WORKER', entity_id: id,
      severity: AuditLog.SEVERITY.WARN, worker_id: id, reason: 'Operator stop requested',
    });
    return this.workerRepo.getById(id);
  }

  _markStopped(id) {
    const w = this.workerRepo.getById(id);
    if (!w) return;
    if (w.status !== WORKER_STATES.STOPPED) {
      this.workerRepo.updateStatus(id, WORKER_STATES.STOPPED, { current_work_id: null, health_reason: 'Runtime shutdown' });
    }
  }

  _publishHeartbeats() {
    if (this._stopped) return;
    for (const id of this.workers.keys()) {
      const w = this.workerRepo.getById(id);
      if (!w || w.status === WORKER_STATES.STOPPED || w.status === WORKER_STATES.QUARANTINED) continue;
      this.workerRepo.heartbeat(id);
    }
  }

  _transition(id, to, reason) {
    const w = this.workerRepo.getById(id);
    if (!w) return;
    const from = w.status;
    if (from === to) return;
    if (!isValidWorkerTransition(from, to)) {
      AuditLog.record({
        event_type: AuditLog.TYPES.INVALID_TRANSITION, entity_type: 'WORKER', entity_id: id,
        severity: AuditLog.SEVERITY.WARN, worker_id: id,
        reason: `Rejected ${from} → ${to}: ${reason}`,
      });
      return;
    }
    this.workerRepo.updateStatus(id, to, { health_reason: reason || null });
    AuditLog.record({
      event_type: `WORKER_${to}`, entity_type: 'WORKER', entity_id: id,
      severity: ['READY','BUSY','STARTING'].includes(to) ? AuditLog.SEVERITY.INFO : AuditLog.SEVERITY.WARN,
      worker_id: id,
      reason: `${from} → ${to}: ${reason || ''}`,
    });
  }

  _spawnLoop(id) {
    (async () => {
      while (!this._stopped) {
        const state = this.workers.get(id);
        if (!state) return;
        try {
          const worker = this.workerRepo.getById(id);
          if (!worker) break;
          if (worker.status === WORKER_STATES.STOPPED || worker.status === WORKER_STATES.QUARANTINED || worker.status === WORKER_STATES.FAILED) {
            await sleep(config.scheduler.pollMs);
            continue;
          }
          if (worker.status === WORKER_STATES.STARTING) {
            await sleep(config.scheduler.pollMs);
            continue;
          }
          if (worker.current_work_id) {
            await this._processCurrent(id, worker);
          }
          await sleep(Math.max(100, Math.floor(config.worker.processTimeMs / 3)));
        } catch (e) {
          await sleep(500);
        }
      }
    })();
  }

  async _processCurrent(id, worker) {
    const state = this.workers.get(id);
    if (state.processing) return;
    const workId = worker.current_work_id;
    if (!workId) return;
    state.processing = true;
    const startedAt = nowMs();
    try {
      if (worker.status !== WORKER_STATES.BUSY) this._transition(id, WORKER_STATES.BUSY, `Processing work ${workId}`);

      if (worker.slow_mode && worker.slow_delay_ms > 0) {
        await sleep(worker.slow_delay_ms);
      } else {
        await sleep(config.worker.processTimeMs);
      }

      const depBreak = this.injectionRepo.getActiveForTarget('DEPENDENCY_BREAK', '*') || this.injectionRepo.getActiveForTarget('DEPENDENCY_BREAK', id);
      if (depBreak) {
        throw new Error(`Dependency failure injected: ${(JSON.parse(depBreak.params || '{}')).name || 'dependency'}`);
      }
      if (worker.crash_mode) {
        const work = this.workRepo.getById(workId);
        this.workService.failWork(workId, id, `Worker crash injected (attempt ${work?.attempts || 1})`, 'CRASH', nowMs() - startedAt);
        return;
      }

      const work = this.workRepo.getById(workId);
      if (!work) { state.processing = false; return; }
      const type = work.type;
      const payload = work.payload ? JSON.parse(work.payload) : {};
      const result = this._simulateBusinessResult(type, payload, worker);
      this.workService.completeWork(workId, id, result, nowMs() - startedAt);
    } catch (err) {
      try {
        const outcome = (worker.crash_mode) ? 'CRASH' : 'FAILURE';
        this.workService.failWork(workId, id, err.message || String(err), outcome, nowMs() - startedAt);
      } catch (_) {}
    } finally {
      state.processing = false;
    }
  }

  _simulateBusinessResult(type, payload, worker) {
    const id = `${worker.id}-${nowMs()}-${Math.random().toString(36).slice(2, 7)}`;
    switch (type) {
      case 'inventory_update':
        return { ok: true, id, action: 'inventory_adjusted', qty: payload?.qty || 0, sku: payload?.sku || 'UNKNOWN' };
      case 'order_process':
        return { ok: true, id, action: 'order_confirmed', order_id: payload?.order_id || 'ORD-' + Math.floor(Math.random() * 1e6) };
      case 'email_send':
        return { ok: true, id, action: 'email_dispatched', to: payload?.to || 'unknown@example.com' };
      case 'payment_charge':
        return { ok: true, id, action: 'payment_settled', amount: payload?.amount || 0, currency: payload?.currency || 'USD' };
      default:
        return { ok: true, id, action: 'generic_processed', type, payload_summary: JSON.stringify(payload || {}).slice(0, 80) };
    }
  }

  listWorkers() { return this.workerRepo.list(); }
  getWorker(id) {
    const w = this.workerRepo.getById(id);
    if (!w) return null;
    const ageMs = w.last_heartbeat ? nowMs() - w.last_heartbeat : null;
    const healthy = w.status === WORKER_STATES.READY || w.status === WORKER_STATES.BUSY;
    let reason = null;
    if (!healthy) reason = `status=${w.status}; ${w.health_reason || 'no health_reason recorded'}`;
    const belief_age_sec = w.updated_at ? (nowMs() - w.updated_at) / 1000 : null;
    let what_changes = null;
    if (w.consecutive_failures >= 3) what_changes = `${5 - w.consecutive_failures} more consecutive successes will mark the worker healthy`;
    else if (w.status === WORKER_STATES.QUARANTINED) what_changes = 'Operator restart required to clear quarantine';
    else if (w.status === WORKER_STATES.STOPPED) what_changes = 'Operator start/restart required';
    return {
      ...w,
      belief: {
        healthy,
        reason,
        age_ms: ageMs,
        updated_at: w.updated_at,
        belief_age_sec,
        what_would_change_this_belief: what_changes,
      },
    };
  }
}

module.exports = WorkerRuntime;
