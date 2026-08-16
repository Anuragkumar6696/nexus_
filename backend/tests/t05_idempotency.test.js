const test = require('node:test');
const assert = require('node:assert/strict');
const { buildHarness } = require('./helpers/testHarness');

test('T-05: Duplicate submission → exactly one effective execution; duplicate-detect event in audit', async () => {
  const h = buildHarness();
  try {
    h.startWorkers(2); h.startBackground();
    const key = 't05-dedup-' + Date.now();
    const a1 = h.services.workService.acceptWork({ idempotency_key: key, type: 'email_send', payload: { to: 'a@x.com' } });
    const a2 = h.services.workService.acceptWork({ idempotency_key: key, type: 'email_send', payload: { to: 'a@x.com' } });
    assert.equal(a1.work.id, a2.work.id, 'duplicate submission returns same underlying work id');
    assert.equal(a2.duplicated, true, 'second submission flagged duplicated=true');
    const done = await h.waitFor(() => {
      const w = h.services.workService.getWork(a1.work.id); return w?.item?.status === 'COMPLETED';
    }, { timeoutMs: 8000 });
    assert.ok(done);
    const attempts = h.services.workService.getWork(a1.work.id).attempts;
    assert.equal(attempts.filter(a => a.outcome === 'SUCCESS').length, 1, 'only ONE successful side-effect execution (dedup prevented duplicate)');
    const events = h.AuditLog.list({ event_type: 'WORK_DUPLICATE_DETECTED' });
    assert.ok(events.some(e => e.entity_id === a1.work.id), 'WORK_DUPLICATE_DETECTED event recorded for this work item');
    const proc = require('../src/repositories/ProcessedWorkRepo');
    const pr = new proc();
    assert.ok(pr.exists(a1.work.id), 'processed_work row written for idempotent replay');
  } finally { h.cleanup(); }
});
