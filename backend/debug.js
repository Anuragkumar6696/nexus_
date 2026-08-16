const { buildHarness } = require('./tests/helpers/testHarness');
const h = buildHarness();

process.on('unhandledRejection', (e) => console.log('UNHANDLED_REJ:', e.message, e.stack));
process.on('uncaughtException', (e) => console.log('UNCAUGHT:', e.message, e.stack));

try {
  h.startWorkers(2);
  h.startBackground();
  const a = h.services.workService.acceptWork({ idempotency_key: 'dbg2-' + Date.now(), type: 'order_process', payload: { o: 1 } });
  console.log('Accepted:', a.work.id);
  const workerRuntime = h.services.workerRuntime;
  const workId = a.work.id;

  setTimeout(() => {
    console.log('\n--- AFTER 100ms ---');
    const w = h.services.workService.workRepo.getById(workId);
    console.log('Work status:', w.status, 'assigned:', w.assigned_to, 'attempts:', w.attempts);
    for (const ww of workerRuntime.listWorkers()) {
      console.log('Worker', ww.id, 'status:', ww.status, 'current:', ww.current_work_id);
    }
    const w1state = workerRuntime.workers.get('worker-1');
    console.log('worker-1 runtime state processing=', w1state?.processing);
  }, 100);

  setTimeout(() => {
    console.log('\n--- MANUAL CALLBACK SIMULATION: complete via API ---');
    try {
      // Simulate worker callback directly, bypassing runtime loop
      const work = h.services.workService.workRepo.getById(workId);
      console.log('Pre-direct: status=' + work.status + ' assigned_to=' + work.assigned_to);
      if (work.assigned_to) {
        const r = h.services.workService.completeWork(workId, work.assigned_to, { ok: true, simulated: true }, 123);
        console.log('Direct complete result:', JSON.stringify({ status: r.work?.status, already: r.already_completed, replay: r.idempotent_replay }));
      }
    } catch (e) {
      console.error('Direct complete ERR:', e.message, e.stack);
    }
    const w = h.services.workService.workRepo.getById(workId);
    console.log('Post-direct: Work status:', w.status);
  }, 2500);

  setTimeout(() => {
    console.log('\n--- FINAL STATE (5s) ---');
    const w = h.services.workService.workRepo.getById(workId);
    console.log('Final work:', w.status, 'completed_at=', w.completed_at, 'processed_by=', w.processed_by);
    for (const ww of workerRuntime.listWorkers()) {
      console.log('Final worker', ww.id, 'status:', ww.status, 'current:', ww.current_work_id, 'consec_failures:', ww.consecutive_failures);
    }
    console.log('\nAudit events for work:');
    for (const ev of h.AuditLog.forEntity('WORK', workId, 20)) {
      console.log(' ', new Date(ev.timestamp).toISOString().slice(11, 23), ev.event_type, (ev.reason || '').slice(0, 80));
    }
    process.exit(0);
  }, 5000);
} catch (e) {
  console.error('Harness ERR:', e.message, e.stack);
  process.exit(1);
}
