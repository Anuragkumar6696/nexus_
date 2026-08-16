const express = require('express');
const cors = require('cors');
const buildControllers = require('./controllers');
const buildRoutes = require('./routes');
const errorHandler = require('./middleware/errorHandler');
const WorkService = require('./services/WorkService');
const RetryScheduler = require('./services/RetryScheduler');
const IdempotencyService = require('./services/IdempotencyService');
const RecoveryService = require('./services/RecoveryService');
const ReleaseService = require('./services/ReleaseService');
const MetricsService = require('./services/MetricsService');
const IncidentService = require('./services/IncidentService');
const CacheService = require('./services/CacheService');
const WorkerRuntime = require('./workers/WorkerRuntime');
const InjectionService = require('./failure-injection/InjectionService');
const { initSchema } = require('./db/schema');

function buildApp() {
  initSchema();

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

  const services = { workService, retryScheduler, idempotencyService, recoveryService, releaseService, metricsService, incidentService, cacheService, workerRuntime, injectionService };
  const controllers = buildControllers({ services });
  const routes = buildRoutes(controllers);

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '10mb' }));
  app.get('/', (_req, res) => {
    const active = releaseService.active();
    res.json({ service: 'NEXUS Reliability & Control Platform', version: active?.version || 'n/a', status: 'OK', docs: 'See IMPLEMENTATION_PLAN.md', endpoints: '/api/*' });
  });
  app.use('/api', routes);
  app.use(errorHandler);

  const runtime = {
    services,
    startBackground() {
      workerRuntime.start();
      recoveryService.runBootRecovery({ workerRuntime });
      retryScheduler.start();
      metricsService.start();
      incidentService.start();
    },
    stopBackground() {
      workerRuntime.stop();
      retryScheduler.stop();
      metricsService.stop();
      incidentService.stop();
    },
  };
  return { app, runtime, services };
}

module.exports = { buildApp };
