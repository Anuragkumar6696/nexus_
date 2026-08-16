const config = require('../config');
const { nowMs } = require('../utils/time');
const { uuid } = require('../utils/ids');
const MetricsRepo = require('../repositories/MetricsRepo');
const ReleaseRepo = require('../repositories/ReleaseRepo');
const WorkRepo = require('../repositories/WorkRepo');
const AuditLog = require('../events/AuditLog');
const { getDb } = require('../db');

class IncidentService {
  constructor() {
    this.metricsRepo = new MetricsRepo();
    this.releaseRepo = new ReleaseRepo();
    this.workRepo = new WorkRepo();
    this._timer = null;
  }
  start() { if (!this._timer) this._timer = setInterval(() => this.tick(), config.incident.pollMs); }
  stop() { if (this._timer) { clearInterval(this._timer); this._timer = null; } }

  listActive() {
    return getDb().prepare(`SELECT * FROM incidents WHERE status = 'ACTIVE' ORDER BY started_at DESC LIMIT 20`).all();
  }
  list() {
    return getDb().prepare(`SELECT * FROM incidents ORDER BY started_at DESC LIMIT 100`).all();
  }
  resolve(id) {
    return getDb().prepare(`UPDATE incidents SET status = 'RESOLVED', ended_at = ? WHERE id = ?`).run(nowMs(), id);
  }

  tick() {
    const buckets = this.metricsRepo.recentBuckets(config.incident.baselineWindowBuckets).reverse();
    if (buckets.length < 2) return;
    const half = Math.floor(buckets.length / 2);
    const early = buckets.slice(0, half);
    const recent = buckets.slice(half);
    const baselineFailures = early.reduce((s, b) => s + b.jobs_failed + b.worker_failures, 0) / Math.max(1, half);
    const recentFailures = recent.reduce((s, b) => s + b.jobs_failed + b.worker_failures, 0) / Math.max(1, buckets.length - half);
    const threshold = baselineFailures === 0 ? Math.max(1, buckets.length - half) : baselineFailures * config.incident.failureRateMultiplierThreshold;
    const activeRelease = this.releaseRepo.getActive();
    const suspectedRelease = activeRelease && activeRelease.deployed_at && nowMs() - activeRelease.deployed_at < 10 * 60 * 1000 ? activeRelease : null;
    if (recentFailures >= threshold) {
      this._ensureOpenIncident({ recentFailures, baselineFailures, suspectedRelease });
    } else {
      this._autoResolveIfQuiet();
    }
  }

  _ensureOpenIncident({ recentFailures, baselineFailures, suspectedRelease }) {
    const db = getDb();
    const open = this.listActive()[0];
    const byStatus = this.workRepo.countByStatus();
    const affected = byStatus.PROCESSING + byStatus.RETRYING + byStatus.DEAD;
    const byWorker = db.prepare(`
      SELECT w.id, w.status, w.consecutive_failures, w.failed_jobs, COUNT(wa.id) AS recent_attempts
      FROM workers w
      LEFT JOIN worker_attempts wa ON wa.worker_id = w.id AND wa.started_at >= ?
      GROUP BY w.id
      HAVING (w.consecutive_failures > 0 OR w.status IN ('DEGRADED','QUARANTINED','FAILED'))
      ORDER BY w.consecutive_failures DESC
      LIMIT 5
    `).all(nowMs() - 10 * 60 * 1000);
    const topWorker = byWorker[0];
    const title = topWorker
      ? `${topWorker.id} is ${topWorker.status.toLowerCase()} (${topWorker.consecutive_failures || 0} consecutive failures)`
      : `Elevated failure rate: ${recentFailures.toFixed(1)} vs baseline ${baselineFailures.toFixed(1)}`;
    const details = {
      baseline_failures_per_bucket: baselineFailures,
      recent_failures_per_bucket: recentFailures,
      workers_affected: byWorker,
      work_counts: byStatus,
    };
    const investigate_first = topWorker
      ? `Investigate ${topWorker.id} status and logs. Next, check suspected release.`
      : suspectedRelease
        ? `Roll back suspected release ${suspectedRelease.version} and observe failure rate.`
        : 'Inspect /api/work with status=DEAD or RETRYING for common error patterns.';
    const nexus_action = topWorker && topWorker.status === 'QUARANTINED'
      ? `NEXUS quarantined ${topWorker.id} after ${topWorker.consecutive_failures} consecutive failures.`
      : 'NEXUS retrying failed work with exponential backoff; monitoring for DEAD-state quarantine.';
    if (open) {
      db.prepare(`UPDATE incidents SET details = ?, affected_count = ?, investigate_first = ?, nexus_action = ? WHERE id = ?`)
        .run(JSON.stringify(details), affected, investigate_first, nexus_action, open.id);
      return open;
    }
    const id = `inc-${uuid().slice(0, 8)}`;
    db.prepare(`
      INSERT INTO incidents (id, title, started_at, status, suspected_release, affected_count, nexus_action, investigate_first, details)
      VALUES (?, ?, ?, 'ACTIVE', ?, ?, ?, ?, ?)
    `).run(id, title, nowMs(), suspectedRelease?.version || null, affected, nexus_action, investigate_first, JSON.stringify(details));
    AuditLog.record({
      event_type: AuditLog.TYPES.INCIDENT_DETECTED, entity_type: 'INCIDENT', entity_id: id,
      severity: AuditLog.SEVERITY.CRITICAL,
      reason: `Failure rate threshold exceeded: recent=${recentFailures.toFixed(2)} baseline=${baselineFailures.toFixed(2)} threshold=${threshold.toFixed(2)}`,
      details: { suspected_release: suspectedRelease?.version || null, affected, top_worker: topWorker?.id || null },
      release_id: suspectedRelease?.id || null,
    });
    return db.prepare(`SELECT * FROM incidents WHERE id = ?`).get(id);
  }

  _autoResolveIfQuiet() {
    const open = this.listActive()[0];
    if (!open) return;
    const age = nowMs() - open.started_at;
    if (age < 5 * 60 * 1000) return;
    this.resolve(open.id);
    AuditLog.record({
      event_type: AuditLog.TYPES.INCIDENT_RESOLVED, entity_type: 'INCIDENT', entity_id: open.id,
      severity: AuditLog.SEVERITY.INFO,
      reason: 'Failure rates returned to baseline for 5+ minutes.',
    });
  }
}

module.exports = IncidentService;
