module.exports = function buildControllers({ services }) {
  const { workService, retryScheduler, workerRuntime, releaseService, metricsService, incidentService, cacheService, idempotencyService, injectionService } = services;

  return {
    health: {
      get: (req, res) => {
        const metrics = metricsService.live(retryScheduler);
        const incidents = incidentService.listActive();
        const inj = injectionService.list();
        const dep = [];
        for (const b of inj.broken_dependencies) dep.push({ name: b, available: false, status: 'DOWN' });
        const allDeps = [{ name: 'db', available: true, status: 'OK', kind: 'sqlite' }, ...dep];
        const degraded = allDeps.filter(d => !d.available).map(d => d.name);
        const workers = metrics.workers;
        const workerBehavioral = workers.QUARANTINED === 0 && workers.FAILED === 0 && workers.DEGRADED <= 1;
        const readiness = degraded.length === 0 && incidents.length === 0 ? 'OK' : 'DEGRADED';
        res.json({
          liveness: 'OK',
          readiness,
          behavioral_health: workerBehavioral ? 'HEALTHY' : 'DEGRADED',
          uptime_ms: Math.floor(process.uptime() * 1000),
          dependencies: allDeps,
          degraded_dependencies: degraded,
          stale_services: [],
          work_counts: metrics.work,
          queue: metrics.queue,
          rates: metrics.rates,
          active_incidents: incidents.length,
        });
      },
    },

    metrics: {
      get: (req, res) => res.json({ ok: true, metrics: metricsService.live(retryScheduler) }),
    },

    incidents: {
      list: (req, res) => res.json({ ok: true, active: incidentService.listActive(), all: incidentService.list() }),
      resolve: (req, res) => { incidentService.resolve(req.params.id); res.json({ ok: true }); },
    },

    work: {
      accept: (req, res) => {
        const { idempotency_key, type, payload, max_attempts } = req.body;
        const out = workService.acceptWork({ idempotency_key, type, payload, max_attempts });
        const sc = out.duplicated ? 409 : 202;
        res.status(sc).json({
          ok: true,
          duplicated: out.duplicated,
          idempotent_replay: out.idempotent_replay,
          id: out.work.id,
          idempotency_key: out.work.idempotency_key,
          status: out.work.status,
          work: out.work,
        });
      },
      list: (req, res) => {
        const { status, release, worker, limit = 100, offset = 0 } = req.query;
        const items = workService.workRepo.list({ status, release, worker, limit, offset });
        res.json({ ok: true, count: items.length, summary: workService.summary(), items });
      },
      get: (req, res) => {
        const out = workService.getWork(req.params.id);
        if (!out?.item) return res.status(404).json({ ok: false, error: 'not found' });
        res.json({ ok: true, ...out });
      },
      summary: (req, res) => res.json({ ok: true, summary: workService.summary() }),
      complete: (req, res) => {
        const { worker_id, result, duration_ms } = req.body;
        const out = workService.completeWork(req.params.id, worker_id, result, duration_ms);
        res.json({ ok: true, status: out.work?.status || 'COMPLETED', already_completed: out.already_completed, idempotent_replay: out.idempotent_replay, cached_result: out.cached_result });
      },
      fail: (req, res) => {
        const { worker_id, error, outcome = 'FAILURE', duration_ms } = req.body;
        const out = workService.failWork(req.params.id, worker_id, error, outcome, duration_ms);
        res.json({ ok: true, ...out });
      },
    },

    workers: {
      list: (req, res) => {
        const items = workerRuntime.listWorkers();
        res.json({ ok: true, items, counts: workerRuntime.workerRepo.counters() });
      },
      get: (req, res) => {
        const w = workerRuntime.getWorker(req.params.id);
        if (!w) return res.status(404).json({ ok: false, error: 'not found' });
        res.json({ ok: true, worker: w });
      },
      belief: (req, res) => {
        const w = workerRuntime.getWorker(req.params.id);
        if (!w) return res.status(404).json({ ok: false, error: 'not found' });
        res.json({ ok: true, id: req.params.id, belief: w.belief });
      },
      restart: (req, res) => res.json({ ok: true, worker: workerRuntime.restart(req.params.id) }),
      stop: (req, res) => res.json({ ok: true, worker: workerRuntime.stopWorker(req.params.id) }),
      quarantine: (req, res) => res.json({ ok: true, worker: workerRuntime.quarantine(req.params.id, req.body?.reason || 'Operator quarantine') }),
      heartbeat: (req, res) => {
        workerRuntime.workerRepo.heartbeat(req.params.id);
        res.json({ ok: true });
      },
    },

    releases: {
      create: (req, res) => {
        const { version, reason, config_json } = req.body;
        const rel = releaseService.create({ version, reason, config_json });
        res.status(201).json({ ok: true, release: rel });
      },
      list: (req, res) => {
        const active = releaseService.active();
        res.json({ ok: true, active, items: releaseService.list() });
      },
      get: (req, res) => {
        const r = releaseService.get(req.params.id);
        if (!r) return res.status(404).json({ ok: false, error: 'not found' });
        res.json({ ok: true, release: r });
      },
      deploy: (req, res) => {
        const rel = releaseService.deploy(req.params.id);
        res.json({ ok: true, release: rel, previous_active: releaseService.list().find(r => r.version === rel.previous_version) || null, rollback_target: rel.rollback_target });
      },
      rollback: (req, res) => {
        const r = releaseService.rollbackActive(req.body?.reason || `Operator rollback via release ${req.params.id}`);
        res.json({ ok: true, from: r.from, to: r.to, release: r.target });
      },
      markBad: (req, res) => {
        const r = releaseService.markBad(req.params.id, req.body?.reason);
        res.json({ ok: true, release: r });
      },
    },

    events: {
      list: (req, res) => {
        const { limit = 200, offset = 0, since, until, event_type, entity_type, entity_id, severity, release_id } = req.query;
        const out = require('../events/AuditLog').list({ limit, offset, since: since ? +since : null, until: until ? +until : null, event_type, entity_type, entity_id, severity, release_id });
        res.json({ ok: true, count: out.length, events: out });
      },
      timeline: (req, res) => {
        const { limit = 200, since } = req.query;
        const events = require('../events/AuditLog').timeline({ limit, since: since ? +since : null });
        res.json({ ok: true, count: events.length, events });
      },
    },

    cache: {
      get: (req, res) => {
        const v = cacheService.get(req.params.key);
        if (!v) return res.status(404).json({ ok: false, error: 'not found' });
        res.json({ ok: true, cache: v });
      },
      list: (req, res) => res.json({ ok: true, summary: cacheService.summary(), items: cacheService.list() }),
      set: (req, res) => {
        const { cache_key, value, db_value, source_of_truth, stale_after_sec } = req.body;
        const k = cache_key || req.params.key;
        if (!k) return res.status(400).json({ ok: false, error: 'cache_key required' });
        const v = cacheService.set(k, value, { db_value, source_of_truth, stale_after_sec });
        res.json({ ok: true, cache: cacheService.get(k) });
      },
      seedExample: (req, res) => res.json({ ok: true, seeded: cacheService.seedInventoryExample() }),
    },

    failures: {
      list: (req, res) => res.json({ ok: true, ...injectionService.list() }),
      crash: (req, res) => res.json({ ok: true, ...injectionService.crashWorker(req.params.id) }),
      kill: (req, res) => res.json({ ok: true, ...injectionService.killWorker(req.params.id) }),
      slow: (req, res) => res.json({ ok: true, ...injectionService.slowWorker(req.params.id, req.body?.delay_ms ?? 2000) }),
      duplicate: (req, res) => res.json({ ok: true, ...injectionService.duplicateWork(req.body.work_id, req.body.count ?? 2) }),
      dependency: (req, res) => res.json({ ok: true, ...injectionService.breakDependency(req.body?.name || 'inventory-svc') }),
      badRelease: (req, res) => res.json({ ok: true, ...injectionService.deployBadRelease(req.body?.version || 'vBAD', req.body?.reason) }),
      resolve: (req, res) => res.json({ ok: true, ...injectionService.resolve(+req.params.id) }),
    },
  };
};
