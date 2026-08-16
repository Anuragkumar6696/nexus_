const path = require('path');
const fs = require('fs');
const os = require('os');

let counter = 0;
function nextDbPath() {
  counter++;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-test-'));
  return path.join(tmp, `test-${process.pid}-${counter}.db`);
}

const REL = [
  '../../src/config',
  '../../src/db',
  '../../src/db/schema',
  '../../src/events/AuditLog',
  '../../src/repositories/WorkRepo',
  '../../src/repositories/WorkerRepo',
  '../../src/repositories/AttemptRepo',
  '../../src/repositories/ProcessedWorkRepo',
  '../../src/repositories/ReleaseRepo',
  '../../src/repositories/CacheRepo',
  '../../src/repositories/InjectionRepo',
  '../../src/repositories/MetricsRepo',
  '../../src/services/WorkService',
  '../../src/services/RetryScheduler',
  '../../src/services/IdempotencyService',
  '../../src/services/RecoveryService',
  '../../src/services/ReleaseService',
  '../../src/services/MetricsService',
  '../../src/services/IncidentService',
  '../../src/services/CacheService',
  '../../src/workers/WorkerRuntime',
  '../../src/failure-injection/InjectionService',
];

function _clearCache() {
  for (const r of REL) {
    const abs = require.resolve(r);
    if (require.cache[abs]) delete require.cache[abs];
  }
}

function buildHarness(dbPathOverride = null) {
  const dbPath = dbPathOverride || nextDbPath();
  process.env.DB_PATH = dbPath;
  _clearCache();

  const dbMod = require('../../src/db');
  const schemaMod = require('../../src/db/schema');
  schemaMod.initSchema();
  const AuditLog = require('../../src/events/AuditLog');
  const WorkService = require('../../src/services/WorkService');
  const RetryScheduler = require('../../src/services/RetryScheduler');
  const IdempotencyService = require('../../src/services/IdempotencyService');
  const RecoveryService = require('../../src/services/RecoveryService');
  const ReleaseService = require('../../src/services/ReleaseService');
  const MetricsService = require('../../src/services/MetricsService');
  const IncidentService = require('../../src/services/IncidentService');
  const CacheService = require('../../src/services/CacheService');
  const WorkerRuntime = require('../../src/workers/WorkerRuntime');
  const InjectionService = require('../../src/failure-injection/InjectionService');

  const workService = new WorkService();
  const retryScheduler = new RetryScheduler({ workRepo: workService.workRepo, workService });
  const idempotencyService = new IdempotencyService();
  const recoveryService = new RecoveryService();
  const releaseService = new ReleaseService();
  const metricsService = new MetricsService();
  const incidentService = new IncidentService();
  const cacheService = new CacheService();
  const workerRuntime = new WorkerRuntime();
  const injectionService = new InjectionService();
  releaseService.bootstrapFirstRelease();
  injectionService.bindRuntime(workerRuntime);

  return {
    dbPath,
    services: { workService, retryScheduler, idempotencyService, recoveryService, releaseService, metricsService, incidentService, cacheService, workerRuntime, injectionService },
    AuditLog,
    cleanup() {
      try { retryScheduler.stop(); } catch (_) {}
      try { metricsService.stop(); } catch (_) {}
      try { incidentService.stop(); } catch (_) {}
      try { workerRuntime.stop(); } catch (_) {}
      try { dbMod.closeDb(); } catch (_) {}
      try { dbMod._rawResetForTest(); } catch (_) {}
    },
    startWorkers(n = 2) { return workerRuntime.start(n); },
    startBackground() { retryScheduler.start(); metricsService.start(); incidentService.start(); },
    stopBackground() { retryScheduler.stop(); metricsService.stop(); incidentService.stop(); workerRuntime.stop(); },
    tickScheduler(times = 1) { for (let i = 0; i < times; i++) retryScheduler.tick(); },
    sleep(ms) { return new Promise(r => setTimeout(r, ms)); },
    async waitFor(pred, { timeoutMs = 5000, tickMs = 80 } = {}) {
      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        try { retryScheduler.tick(); } catch (_) {}
        try {
          if (await pred()) return true;
        } catch (_) {}
        await this.sleep(tickMs);
      }
      return false;
    },
  };
}

module.exports = { buildHarness, nextDbPath };
