const test = require('node:test');
const assert = require('node:assert/strict');
const { buildHarness, nextDbPath } = require('./helpers/testHarness');

test('T-06: Restart backend mid-retries → retry count NOT reset; next execution uses correct attempt #', async () => {
  const dbPath = nextDbPath();
  let workId;
  await (async function firstBoot() {
    const h = buildHarness(dbPath);
    try {
      h.startWorkers(2);
      h.services.injectionService.breakDependency('t06-db');
      h.startBackground();
      const a = h.services.workService.acceptWork({ idempotency_key: 't06-retrycount', type: 'payment_charge', payload: {}, max_attempts: 5 });
      workId = a.work.id;
      const got2 = await h.waitFor(() => {
        const w = h.services.workService.workRepo.getById(workId);
        return w?.attempts >= 2;
      }, { timeoutMs: 12000 });
      assert.ok(got2, 'attempts incremented at least twice by time of "crash"');
    } finally { h.cleanup(); }
  })();
  let attemptsAfterFirstBoot;
  await (async function restartAndCheck() {
    const h = buildHarness(dbPath);
    try {
      h.services.recoveryService.runBootRecovery();
      const w = h.services.workService.workRepo.getById(workId);
      attemptsAfterFirstBoot = w.attempts;
      assert.ok(attemptsAfterFirstBoot >= 2, `after restart, attempts >= 2 (actual: ${attemptsAfterFirstBoot}) — NOT reset to 0`);
      h.startWorkers(2);
      h.services.injectionService.breakDependency('t06-db');
      h.startBackground();
      const again = await h.waitFor(() => {
        const w2 = h.services.workService.workRepo.getById(workId);
        return w2?.attempts >= attemptsAfterFirstBoot + 1;
      }, { timeoutMs: 15000 });
      assert.ok(again, `after restart scheduler increments attempts past ${attemptsAfterFirstBoot} (continuity preserved)`);
      const w2 = h.services.workService.workRepo.getById(workId);
      assert.ok(w2.status === 'DEAD' || w2.status === 'RETRYING' || w2.status === 'PROCESSING', 'no invalid state after reboot continue');
    } finally { h.cleanup(); }
  })();
});
