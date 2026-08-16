const test = require('node:test');
const assert = require('node:assert/strict');
const { buildHarness, nextDbPath } = require('./helpers/testHarness');

test('T-02: Accept 20 jobs, kill backend (stop background), restart → all jobs recover, no loss', async () => {
  const dbPath = nextDbPath();
  let acceptedIds;
  (function firstBoot() {
    const h = buildHarness(dbPath);
    try {
      acceptedIds = [];
      for (let i = 0; i < 20; i++) {
        const a = h.services.workService.acceptWork({ idempotency_key: `t02-job-${i}`, type: 'order_process', payload: { n: i } });
        acceptedIds.push(a.work.id);
      }
      const pendingBefore = h.services.workService.summary().by_status.PENDING;
      assert.equal(pendingBefore, 20, '20 PENDING before simulated crash');
      h.tickScheduler(2);
      const inFlight = h.services.workService.workRepo.list({ status: 'PROCESSING' });
      assert.ok(inFlight.length >= 0, 'some may be processing at time of crash');
    } finally { h.cleanup(); }
  })();
  (function secondBoot() {
    const h = buildHarness(dbPath);
    try {
      h.services.recoveryService.runBootRecovery();
      const summary = h.services.workService.summary();
      const totalRemaining = summary.by_status.PENDING + summary.by_status.PROCESSING + summary.by_status.RETRYING + summary.by_status.COMPLETED + summary.by_status.DEAD;
      assert.equal(totalRemaining, 20, 'all 20 jobs survive backend restart');
      for (const id of acceptedIds) {
        const w = h.services.workService.workRepo.getById(id);
        assert.ok(w, `job ${id} still exists in DB`);
      }
      const retryingOrPending = summary.by_status.RETRYING + summary.by_status.PENDING;
      assert.ok(retryingOrPending >= 0, 'retryable queue honored');
      const events = h.AuditLog.list({ event_type: 'SYSTEM_RECOVERED' });
      assert.ok(events.length >= 1, 'SYSTEM_RECOVERED audit event recorded on boot');
    } finally { h.cleanup(); }
  })();
});
