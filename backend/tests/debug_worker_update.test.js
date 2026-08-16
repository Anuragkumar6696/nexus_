const path = require('path');
const fs = require('fs');
const os = require('os');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nxdbg-'));
process.env.DB_PATH = path.join(tmpDir, 'test.db');

const MODULES = [
  './src/db',
  './src/db/schema',
  './src/utils/time',
  './src/utils/ids',
  './src/utils/crypto',
  './src/utils/state',
  './src/repositories/WorkRepo',
  './src/repositories/WorkerRepo',
  './src/repositories/AttemptRepo',
  './src/repositories/ProcessedWorkRepo',
  './src/repositories/ReleaseRepo',
  './src/repositories/CacheRepo',
  './src/repositories/InjectionRepo',
  './src/repositories/MetricsRepo',
  './src/repositories/IncidentRepo',
];
const abspath = (p) => require.resolve(path.join(process.cwd(), p));
for (const m of MODULES) {
  try { delete require.cache[abspath(m)]; } catch (_) {}
}

const { getDb, closeDb } = require('../src/db');
const { initSchema } = require('../src/db/schema');
const { WORK_STATES, WORKER_STATES } = require('../src/utils/state');
const { nowMs } = require('../src/utils/time');
const WorkRepo = require('../src/repositories/WorkRepo');
const WorkerRepo = require('../src/repositories/WorkerRepo');
const AttemptRepo = require('../src/repositories/AttemptRepo');
const ProcessedWorkRepo = require('../src/repositories/ProcessedWorkRepo');
const { deterministicOutcomeHash } = require('../src/utils/crypto');

const db = getDb();
initSchema();
const wr = new WorkRepo();
const wkr = new WorkerRepo();
const ar = new AttemptRepo();
const pr = new ProcessedWorkRepo();

// Create worker
wkr.upsert('worker-1');
console.log('BEFORE:', wkr.getById('worker-1'));
console.log('WORKER_STATES.READY =', JSON.stringify(WORKER_STATES.READY));

const opts = { current_work_id: null, bump_success: true, consecutive_reset: true, health_reason: null };
console.log('Calling updateStatus with opts:', JSON.stringify(opts));
try {
  const r = wkr.updateStatus('worker-1', WORKER_STATES.READY, opts);
  console.log('SUCCESS! result.changes =', r.changes);
  console.log('AFTER:', wkr.getById('worker-1'));
} catch (e) {
  console.error('SQL FAIL:', e.message);
  console.error('Stack:', e.stack);
}

console.log('\n--- Now test accept/start/complete without worker runtime ---');
const workId = 'w-test-' + Date.now();
const ik = 'ik-' + Date.now();
wr.insert({ id: workId, idempotency_key: ik, type: 'test', payload_json: '{}', max_attempts: 5 });
const workerId = 'worker-1';
const assigned = wr.assign(workId, workerId, WORK_STATES.PROCESSING);
console.log('Assigned:', assigned?.changes, 'attempts after assign =', wr.getById(workId).attempts);
wkr.setCurrentWork(workerId, workId);
ar.insert({ work_id: workId, worker_id: workerId, attempt_num: 1, started_at: nowMs() });
const attemptRow = db.prepare('SELECT id FROM worker_attempts WHERE work_id = ? ORDER BY id DESC LIMIT 1').get(workId);
console.log('Attempt row id:', attemptRow);

// Now complete
const lastId = () => db.prepare('SELECT id FROM worker_attempts WHERE work_id = ? ORDER BY id DESC LIMIT 1').get(workId).id;
const result = { ok: true };
const outcomeHash = deterministicOutcomeHash(workId, result);
try {
  const out = db.transaction(() => {
    pr.insert({ work_id: workId, worker_id: workerId, outcome_hash: outcomeHash, result_json: result });
    wr.updateStatus(workId, WORK_STATES.COMPLETED, { outcome: result, processed_by: workerId });
    ar.finalize(lastId(), { outcome: 'SUCCESS', duration_ms: 123 });
    wkr.updateStatus(workerId, WORKER_STATES.READY, {
      current_work_id: null, bump_success: true, consecutive_reset: true, health_reason: null,
    });
    return wr.getById(workId);
  })();
  console.log('COMPLETE SUCCESS! final work status:', out.status, 'processed_by:', out.processed_by);
  console.log('Final worker:', wkr.getById(workerId));
  console.log('Final attempts:', ar.forWork(workId).length);
} catch (e) {
  console.error('COMPLETE FAIL:', e.message);
  console.error('Stack:', e.stack);
}
closeDb();
