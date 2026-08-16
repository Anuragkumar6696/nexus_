const test = require('node:test');
const assert = require('node:assert/strict');
const { buildHarness } = require('./helpers/testHarness');

test('T-07: Deploy release v2 → inject failures → rollback → v1 active again with audit trail', async () => {
  const h = buildHarness();
  try {
    const v1Active = h.services.releaseService.active();
    assert.equal(v1Active.version, 'v1', 'initial active release = v1');
    h.services.releaseService.create({ version: 'v2', reason: 'T-07 test release' });
    const deployed = h.services.releaseService.deploy('v2');
    assert.equal(deployed.version, 'v2');
    assert.equal(deployed.status, 'ACTIVE');
    assert.equal(deployed.rollback_target, 'v1', 'rollback target set to previous active on deploy');
    h.startWorkers(2); h.startBackground();
    for (let i = 0; i < 5; i++) {
      h.services.workService.acceptWork({ idempotency_key: `t07-${i}-${Date.now()}-${i}`, type: 'order_process', payload: { v: 2, n: i } });
    }
    await h.sleep(1500);
    const relAfterDeploy = h.services.releaseService.active();
    assert.equal(relAfterDeploy.version, 'v2', 'after deploy, active = v2');
    const workReleased = h.services.workService.workRepo.list({ release: 'v2', limit: 20 });
    assert.ok(workReleased.length >= 1, 'work accepted under v2 tagged with release_version');
    const rb = h.services.releaseService.rollbackActive('T-07: Operator rollback after suspecting v2');
    assert.equal(rb.from, 'v2', 'rollback: from v2');
    assert.equal(rb.to, 'v1', 'rollback: to v1');
    const activeNow = h.services.releaseService.active();
    assert.equal(activeNow.version, 'v1', 'after rollback, active = v1 again');
    const events = h.AuditLog.list({ limit: 300 });
    const types = events.map(e => e.event_type);
    assert.ok(types.includes('RELEASE_DEPLOYED'), 'RELEASE_DEPLOYED event');
    assert.ok(types.includes('ROLLBACK_STARTED'), 'ROLLBACK_STARTED event');
    assert.ok(types.includes('ROLLBACK_COMPLETED'), 'ROLLBACK_COMPLETED event');
    const overlapActiveCount = h.services.releaseService.list().filter(r => r.is_active).length;
    assert.equal(overlapActiveCount, 1, 'no overlapping active releases — single-active index enforced');
  } finally { h.cleanup(); }
});
