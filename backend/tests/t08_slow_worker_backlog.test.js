const test = require('node:test');
const assert = require('node:assert/strict');
const { buildHarness } = require('./helpers/testHarness');

test('T-08: Slow worker mode → backlog growth visible in metrics (queue_depth & oldest_pending_age grow)', async () => {
  const h = buildHarness();
  try {
    const workers = h.startWorkers(1);
    h.services.injectionService.slowWorker(workers[0], 1000);
    h.startBackground();
    for (let i = 0; i < 12; i++) {
      h.services.workService.acceptWork({ idempotency_key: `t08-slow-${i}`, type: 'order_process', payload: { n: i } });
    }
    await h.sleep(2500);
    const metrics = h.services.metricsService.live(h.services.retryScheduler);
    assert.ok(metrics.queue.depth >= 3, `backlog visible: queue.depth=${metrics.queue.depth} >= 3`);
    assert.ok(metrics.queue.oldest_pending_age_ms >= 1500, `oldest_pending_age_ms=${metrics.queue.oldest_pending_age_ms} shows age accumulation`);
    const events = h.AuditLog.list({ event_type: 'FAILURE_INJECTED' });
    assert.ok(events.length >= 1, 'FAILURE_INJECTED event for WORKER_SLOW present in audit');
  } finally { h.cleanup(); }
});
