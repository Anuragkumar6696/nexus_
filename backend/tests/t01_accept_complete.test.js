const test = require('node:test');
const assert = require('node:assert/strict');
const { buildHarness } = require('./helpers/testHarness');

test('T-01: Accept work → worker processes → COMPLETED with full audit trail', async () => {
  const h = buildHarness();
  try {
    h.startWorkers(2);
    h.startBackground();
    const idKey = 't01-first-' + Date.now();
    const accepted = h.services.workService.acceptWork({ idempotency_key: idKey, type: 'order_process', payload: { order_id: 'T01-A1' } });
    assert.equal(accepted.work.status, 'PENDING', 'initial status should be PENDING');
    assert.equal(accepted.duplicated, false);
    const got = await h.waitFor(() => {
      const w = h.services.workService.getWork(accepted.work.id);
      return w?.item?.status === 'COMPLETED';
    }, { timeoutMs: 8000 });
    assert.ok(got, 'work should reach COMPLETED within timeout');
    const final = h.services.workService.getWork(accepted.work.id);
    assert.equal(final.item.status, 'COMPLETED');
    assert.ok(final.attempts.length >= 1, 'at least one worker_attempt row');
    const types = final.events.map(e => e.event_type);
    assert.ok(types.includes('WORK_ACCEPTED'), 'audit trail includes WORK_ACCEPTED');
    assert.ok(types.includes('WORK_STARTED'), 'audit trail includes WORK_STARTED');
    assert.ok(types.includes('WORK_COMPLETED'), 'audit trail includes WORK_COMPLETED');
    assert.ok(final.item.processed_by, 'processed_by worker recorded');
    assert.ok(final.item.completed_at, 'completed_at timestamp set');
  } finally { h.cleanup(); }
});
