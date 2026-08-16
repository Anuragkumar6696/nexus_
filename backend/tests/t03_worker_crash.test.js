const test = require('node:test');
const assert = require('node:assert/strict');
const { buildHarness } = require('./helpers/testHarness');

test('T-03: Worker crash mid-job → retry on another worker → eventual success', async () => {
  const h = buildHarness();
  try {
    const workers = h.startWorkers(3);
    h.startBackground();
    h.services.injectionService.crashWorker(workers[0]);
    const accepted = h.services.workService.acceptWork({
      idempotency_key: 't03-crash-' + Date.now(), type: 'inventory_update', payload: { sku: 'SKU-T03', qty: 5 }, max_attempts: 4,
    });
    const done = await h.waitFor(() => {
      const w = h.services.workService.getWork(accepted.work.id);
      return w?.item?.status === 'COMPLETED' && w.item.attempts >= 2;
    }, { timeoutMs: 15000 });
    assert.ok(done, 'crashing job retried on non-crashed worker and COMPLETED with >=2 attempts');
    const w = h.services.workService.getWork(accepted.work.id);
    const attempts = w.attempts;
    assert.ok(attempts.some(a => a.outcome === 'CRASH'), 'at least one CRASH attempt recorded');
    assert.ok(attempts.some(a => a.outcome === 'SUCCESS'), 'at least one SUCCESS attempt recorded');
  } finally { h.cleanup(); }
});
