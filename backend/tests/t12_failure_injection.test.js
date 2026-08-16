const test = require('node:test');
const assert = require('node:assert/strict');
const { buildHarness } = require('./helpers/testHarness');

test('T-12: All 6 failure injection APIs work deterministically; every injection creates FAILURE_INJECTED audit event', async () => {
  const h = buildHarness();
  try {
    const workers = h.startWorkers(2);
    const a = h.services.injectionService.crashWorker(workers[0]);
    assert.ok(a.ok, 'crashWorker ok');
    const w1 = h.services.workerRuntime.getWorker(workers[0]);
    assert.equal(w1.crash_mode, 1, 'crash_mode flipped on worker row');
    const b = h.services.injectionService.slowWorker(workers[1], 1500);
    assert.ok(b.ok, 'slowWorker ok');
    const w2 = h.services.workerRuntime.getWorker(workers[1]);
    assert.equal(w2.slow_mode, 1);
    assert.equal(w2.slow_delay_ms, 1500);
    const c = h.services.injectionService.killWorker(workers[0]);
    assert.ok(c.ok, 'kill ok');
    const wDead = h.services.workerRuntime.getWorker(workers[0]);
    assert.equal(wDead.status, 'QUARANTINED', 'kill → QUARANTINED');
    const job = h.services.workService.acceptWork({ idempotency_key: 't12-' + Date.now(), type: 'order_process', payload: {} });
    const d = h.services.injectionService.duplicateWork(job.work.id, 3);
    assert.ok(d.ok, 'duplicateWork ok (idempotency merges)');
    const e = h.services.injectionService.breakDependency('t12-inv');
    assert.ok(e.ok, 'breakDependency ok');
    const broken = h.services.injectionService.list().broken_dependencies;
    assert.ok(broken.includes('t12-inv'), 'broken_dependency list includes injected name');
    const f = h.services.injectionService.deployBadRelease('vBAD-T12', 'T-12 injection');
    assert.ok(f.ok, 'deployBadRelease ok');
    assert.equal(h.services.releaseService.active().version, 'vBAD-T12');
    const events = h.AuditLog.list({ event_type: 'FAILURE_INJECTED', limit: 200 });
    assert.ok(events.length >= 6, `≥6 FAILURE_INJECTED events (actual: ${events.length}) — crash/slow/kill/dup/dep/badrel all recorded`);
    const active = h.services.injectionService.list().active;
    const firstActive = active[0];
    const r = h.services.injectionService.resolve(firstActive.id);
    assert.equal(r.ok, true, 'resolve injection ok');
    const after = h.AuditLog.list({ event_type: 'FAILURE_RESOLVED', limit: 5 });
    assert.ok(after.length >= 1, 'FAILURE_RESOLVED audit event after resolve()');
  } finally { h.cleanup(); }
});
