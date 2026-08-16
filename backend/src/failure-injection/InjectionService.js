const { nowMs } = require('../utils/time');
const AuditLog = require('../events/AuditLog');
const InjectionRepo = require('../repositories/InjectionRepo');
const WorkerRepo = require('../repositories/WorkerRepo');
const ReleaseService = require('../services/ReleaseService');
const IdempotencyService = require('../services/IdempotencyService');

class InjectionService {
  constructor() {
    this.injectionRepo = new InjectionRepo();
    this.workerRepo = new WorkerRepo();
    this.releaseService = new ReleaseService();
    this.idempotency = new IdempotencyService();
  }

  list() {
    return {
      active: this.injectionRepo.listActive(),
      recent: this.injectionRepo.list(),
      broken_dependencies: this.injectionRepo.listActive()
        .filter(i => i.type === 'DEPENDENCY_BREAK')
        .map(i => JSON.parse(i.params || '{}').name || i.target),
    };
  }

  crashWorker(workerId) {
    const w = this._assertWorker(workerId);
    this.workerRepo.setCrashMode(workerId, true);
    const ins = this.injectionRepo.insert({ type: 'WORKER_CRASH', target: workerId, params: {} });
    this._record(AuditLog.TYPES.FAILURE_INJECTED, 'WORKER', workerId, AuditLog.SEVERITY.WARN, 'Injected: worker will CRASH before next ack', { injection_id: ins.lastInsertRowid });
    return this._ok(ins.lastInsertRowid, `Crash mode enabled for ${workerId}`);
  }

  killWorker(workerId) {
    const w = this._assertWorker(workerId);
    this.workerRepo.setCrashMode(workerId, true);
    const WorkerRuntime = require('../workers/WorkerRuntime');
    try {
      if (this._runtime) this._runtime.quarantine(workerId, 'Killed via failure injection');
      else {
        this.workerRepo.setQuarantine(workerId, 'Killed via failure injection');
        AuditLog.record({
          event_type: AuditLog.TYPES.WORKER_QUARANTINED, entity_type: 'WORKER', entity_id: workerId,
          severity: AuditLog.SEVERITY.ERROR, worker_id: workerId, reason: 'Kill injection',
        });
      }
    } catch (_) {}
    const ins = this.injectionRepo.insert({ type: 'WORKER_KILL', target: workerId, params: {} });
    this._record(AuditLog.TYPES.FAILURE_INJECTED, 'WORKER', workerId, AuditLog.SEVERITY.ERROR, `Injected: killed and quarantined ${workerId}`, { injection_id: ins.lastInsertRowid });
    return this._ok(ins.lastInsertRowid, `${workerId} killed → QUARANTINED`);
  }

  slowWorker(workerId, delayMs = 2000) {
    const w = this._assertWorker(workerId);
    this.workerRepo.setSlowMode(workerId, true, delayMs);
    const ins = this.injectionRepo.insert({ type: 'WORKER_SLOW', target: workerId, params: { delay_ms: delayMs } });
    this._record(AuditLog.TYPES.FAILURE_INJECTED, 'WORKER', workerId, AuditLog.SEVERITY.WARN, `Injected: worker made slow (+${delayMs}ms)`, { injection_id: ins.lastInsertRowid, delay_ms: delayMs });
    return this._ok(ins.lastInsertRowid, `${workerId} delayed by ${delayMs}ms per job`);
  }

  duplicateWork(workId, count = 2) {
    const results = this.idempotency.createDuplicate(workId, count);
    const ins = this.injectionRepo.insert({ type: 'DUPLICATE_WORK', target: workId, params: { count, results: results.map(r => ({ work_id: r.work.id, duplicated: r.duplicated })) } });
    return this._ok(ins.lastInsertRowid, `Submitted duplicate work ${count}x (idempotency layer should merge)`, { results });
  }

  breakDependency(name = 'inventory-svc') {
    const existing = this.injectionRepo.getActiveForTarget('DEPENDENCY_BREAK', '*');
    if (existing) return this._ok(existing.id, `Dependency already broken: ${JSON.parse(existing.params || '{}').name || '*'}`);
    const ins = this.injectionRepo.insert({ type: 'DEPENDENCY_BREAK', target: '*', params: { name } });
    this._record(AuditLog.TYPES.FAILURE_INJECTED, 'INJECTION', `dep-${name}`, AuditLog.SEVERITY.ERROR, `Injected: dependency broken: ${name}`, { injection_id: ins.lastInsertRowid, kind: 'DEPENDENCY_BREAK' });
    this._record(AuditLog.TYPES.DEPENDENCY_BROKEN, 'DEPENDENCY', name, AuditLog.SEVERITY.ERROR, `Injected: dependency broken: ${name}`, { injection_id: ins.lastInsertRowid });
    return this._ok(ins.lastInsertRowid, `Dependency ${name} broken: all workers will report failures until restored`);
  }

  deployBadRelease(version, badReason = 'Known-bad release (failure injection test)') {
    try { this.releaseService.create({ version, reason: badReason, config_json: { bad: true } }); } catch (_) {}
    const rel = this.releaseService.deploy(version);
    this.releaseService.markBad(rel.id, badReason);
    const ins = this.injectionRepo.insert({ type: 'BAD_RELEASE', target: rel.version, params: { version, bad_reason: badReason, release_id: rel.id } });
    this._record(AuditLog.TYPES.FAILURE_INJECTED, 'RELEASE', rel.id, AuditLog.SEVERITY.CRITICAL, `Injected: bad release ${version} deployed and flagged BAD`, { injection_id: ins.lastInsertRowid, release_id: rel.id });
    return this._ok(ins.lastInsertRowid, `Bad release ${version} deployed and marked. Active release: ${version}. Roll back to correct.`, { release: this.releaseService.active() });
  }

  resolve(id) {
    const r = this.injectionRepo.resolve(id);
    this._record(AuditLog.TYPES.FAILURE_RESOLVED, 'INJECTION', String(id), AuditLog.SEVERITY.INFO, 'Operator resolved failure injection', {});
    this._cleanupRuntimeSideEffectsAfterResolve(id);
    return { ok: true, changes: r?.changes || 0 };
  }

  bindRuntime(rt) { this._runtime = rt; }

  _cleanupRuntimeSideEffectsAfterResolve(injectionId) {
    const all = this.injectionRepo.list();
    const row = all.find(r => r.id === injectionId);
    if (!row) return;
    if (row.type === 'WORKER_CRASH') this.workerRepo.setCrashMode(row.target, false);
    if (row.type === 'WORKER_SLOW') this.workerRepo.setSlowMode(row.target, false);
  }

  _assertWorker(id) {
    const w = this.workerRepo.getById(id);
    if (!w) throw new Error(`worker ${id} not found`);
    return w;
  }
  _record(type, et, eid, severity, reason, details) {
    AuditLog.record({ event_type: type, entity_type: et, entity_id: eid, severity, reason, details });
  }
  _ok(id, message, extra = {}) { return { id, ok: true, message, ...extra }; }
}

module.exports = InjectionService;
