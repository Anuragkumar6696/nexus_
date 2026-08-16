const { Router } = require('express');
const { validateBody, withParams } = require('../middleware/validate');

module.exports = function buildRoutes(c) {
  const router = Router();

  router.get('/health', withParams(c.health.get));
  router.get('/metrics', withParams(c.metrics.get));
  router.get('/incidents', withParams(c.incidents.list));
  router.post('/incidents/:id/resolve', withParams(c.incidents.resolve));

  router.post('/work', validateBody({ type: { required: true, type: 'string' }, payload: { required: true } }), withParams(c.work.accept));
  router.get('/work/summary', withParams(c.work.summary));
  router.get('/work', withParams(c.work.list));
  router.get('/work/:id', withParams(c.work.get));
  router.post('/work/:id/complete', validateBody({ worker_id: { required: true, type: 'string' } }), withParams(c.work.complete));
  router.post('/work/:id/fail', validateBody({ worker_id: { required: true, type: 'string' }, error: { required: true } }), withParams(c.work.fail));

  router.get('/workers', withParams(c.workers.list));
  router.get('/workers/:id', withParams(c.workers.get));
  router.get('/workers/:id/belief', withParams(c.workers.belief));
  router.post('/workers/:id/restart', withParams(c.workers.restart));
  router.post('/workers/:id/stop', withParams(c.workers.stop));
  router.post('/workers/:id/quarantine', withParams(c.workers.quarantine));
  router.post('/workers/:id/heartbeat', withParams(c.workers.heartbeat));

  router.post('/releases', validateBody({ version: { required: true, type: 'string' } }), withParams(c.releases.create));
  router.get('/releases', withParams(c.releases.list));
  router.get('/releases/:id', withParams(c.releases.get));
  router.post('/releases/:id/deploy', withParams(c.releases.deploy));
  router.post('/releases/:id/rollback', withParams(c.releases.rollback));
  router.post('/releases/:id/mark-bad', withParams(c.releases.markBad));

  router.get('/events', withParams(c.events.list));
  router.get('/timeline', withParams(c.events.timeline));

  router.get('/cache/seed', withParams(c.cache.seedExample));
  router.get('/cache', withParams(c.cache.list));
  router.get('/cache/:key', withParams(c.cache.get));
  router.post('/cache', withParams(c.cache.set));

  router.get('/failures', withParams(c.failures.list));
  router.post('/failures/worker/:id/crash', withParams(c.failures.crash));
  router.post('/failures/worker/:id/kill', withParams(c.failures.kill));
  router.post('/failures/worker/:id/slow', withParams(c.failures.slow));
  router.post('/failures/duplicate', validateBody({ work_id: { required: true, type: 'string' } }), withParams(c.failures.duplicate));
  router.post('/failures/dependency', withParams(c.failures.dependency));
  router.post('/failures/release', withParams(c.failures.badRelease));
  router.delete('/failures/:id', withParams(c.failures.resolve));

  return router;
};
