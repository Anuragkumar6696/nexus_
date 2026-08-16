const test = require('node:test');
const assert = require('node:assert/strict');
const { buildHarness } = require('./helpers/testHarness');

test('T-04: Continuous failures → retry limit reached → DEAD/QUARANTINED, never rescheduled', async () => {
  const h = buildHarness();
  try {
    const workers = h.startWorkers(2);
    h.services.injectionService.breakDependency('t04-db');
    h.startBackground();
    const accepted = h.services.workService.acceptWork({
      idempotency_key: 't04-dead-' + Date.now(), type: 'payment_charge', payload: { amt: 10 }, max_attempts: 3,
    });
    const dead = await h.waitFor(() => {
      const w = h.services.workService.getWork(accepted.work.id);
      return w?.item?.status === 'DEAD';
    }, { timeoutMs: 20000 });
    assert.ok(dead, 'work should reach DEAD after max retries exhausted');
    const final = h.services.workService.getWork(accepted.work.id);
    assert.equal(final.item.attempts, 3, 'attempts persisted at max');
    const types = final.events.map(e => e.event_type);
    assert.ok(types.includes('WORK_DEAD'), 'WORK_DEAD audit event emitted');
    assert.ok(types.includes('RETRY_SCHEDULED'), 'RETRY_SCHEDULED events present');
    let additionalDeadTransitions = 0;
    h.tickScheduler(5);
    await h.sleep(200);
    const after = h.services.workService.workRepo.getById(accepted.work.id);
    assert.equal(after.status, 'DEAD', 'DEAD work is not rescheduled by scheduler');
    assert.equal(after.attempts, final.item.attempts, 'attempt counter not changed by scheduler ticks');
    additionalDeadTransitions++;
  } finally { h.cleanup(); }
});
