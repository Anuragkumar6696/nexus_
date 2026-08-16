const test = require('node:test');
const assert = require('node:assert/strict');
const { buildHarness } = require('./helpers/testHarness');

test('T-09: Backlog drains at controlled rate (recovery token bucket); scheduler respects rate limit, not overloading workers', async () => {
  const h = buildHarness();
  try {
    h.services.retryScheduler.setRecoveryRate(4);
    h.startWorkers(2);
    for (let i = 0; i < 20; i++) {
      h.services.workService.acceptWork({ idempotency_key: `t09-bk-${i}-${Date.now()}`, type: 'order_process', payload: { n: i } });
    }
    const before = h.services.workService.summary().by_status;
    assert.equal(before.PENDING, 20, 'backlog of 20 in queue at t=0');
    const recoveryBefore = h.services.retryScheduler.recoveryState;
    assert.equal(recoveryBefore.ratePerSec, 4, 'rate limit set to 4/sec');
    h.startBackground();
    await h.sleep(3200);
    const after = h.services.workService.summary().by_status;
    const processedInWindow = after.COMPLETED + after.PROCESSING;
    const maxAllowed = 16;
    assert.ok(processedInWindow <= maxAllowed, `drained ${processedInWindow} <= ${maxAllowed} (4/s*4s = cap, includes small buffer for in-flight)`);
    const rs = h.services.retryScheduler.recoveryState;
    assert.ok(rs.active, 'recovery reported ACTIVE while backlog non-zero');
  } finally { h.cleanup(); }
});
