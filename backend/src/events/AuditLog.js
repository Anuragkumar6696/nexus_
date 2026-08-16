const { getDb } = require('../db');
const { nowMs } = require('../utils/time');

const SEVERITY = Object.freeze({
  DEBUG: 'DEBUG', INFO: 'INFO', WARN: 'WARN', ERROR: 'ERROR', CRITICAL: 'CRITICAL',
});

const TYPES = Object.freeze({
  WORK_ACCEPTED: 'WORK_ACCEPTED',
  WORK_ASSIGNED: 'WORK_ASSIGNED',
  WORK_STARTED: 'WORK_STARTED',
  WORK_COMPLETED: 'WORK_COMPLETED',
  WORK_FAILED: 'WORK_FAILED',
  RETRY_SCHEDULED: 'RETRY_SCHEDULED',
  WORK_DEAD: 'WORK_DEAD',
  WORK_DUPLICATE_DETECTED: 'WORK_DUPLICATE_DETECTED',
  WORKER_STARTED: 'WORKER_STARTED',
  WORKER_READY: 'WORKER_READY',
  WORKER_BUSY: 'WORKER_BUSY',
  WORKER_DEGRADED: 'WORKER_DEGRADED',
  WORKER_FAILED: 'WORKER_FAILED',
  WORKER_RESTARTED: 'WORKER_RESTARTED',
  WORKER_QUARANTINED: 'WORKER_QUARANTINED',
  WORKER_STOPPED: 'WORKER_STOPPED',
  WORKER_HEARTBEAT: 'WORKER_HEARTBEAT',
  RELEASE_CREATED: 'RELEASE_CREATED',
  RELEASE_DEPLOYED: 'RELEASE_DEPLOYED',
  ROLLBACK_STARTED: 'ROLLBACK_STARTED',
  ROLLBACK_COMPLETED: 'ROLLBACK_COMPLETED',
  RELEASE_FAILED: 'RELEASE_FAILED',
  FAILURE_INJECTED: 'FAILURE_INJECTED',
  FAILURE_RESOLVED: 'FAILURE_RESOLVED',
  DEPENDENCY_BROKEN: 'DEPENDENCY_BROKEN',
  DEPENDENCY_RESTORED: 'DEPENDENCY_RESTORED',
  DATA_DISAGREEMENT: 'DATA_DISAGREEMENT',
  CACHE_STALE: 'CACHE_STALE',
  INCIDENT_DETECTED: 'INCIDENT_DETECTED',
  INCIDENT_RESOLVED: 'INCIDENT_RESOLVED',
  RECOVERY_STARTED: 'RECOVERY_STARTED',
  RECOVERY_STOPPED: 'RECOVERY_STOPPED',
  BACKLOG_GROWTH_ALERT: 'BACKLOG_GROWTH_ALERT',
  SYSTEM_STARTED: 'SYSTEM_STARTED',
  SYSTEM_RECOVERED: 'SYSTEM_RECOVERED',
  INVALID_TRANSITION: 'INVALID_TRANSITION',
});

let insertStmt = null;

function _ensureStmt() {
  if (insertStmt) return insertStmt;
  const db = getDb();
  insertStmt = db.prepare(`
    INSERT INTO events (timestamp, event_type, entity_type, entity_id, severity, reason, details, worker_id, release_id)
    VALUES (@timestamp, @event_type, @entity_type, @entity_id, @severity, @reason, @details, @worker_id, @release_id)
  `);
  return insertStmt;
}

function record({ event_type, entity_type, entity_id, severity = 'INFO', reason = null, details = null, worker_id = null, release_id = null, timestamp = null }) {
  if (!event_type || !entity_type || !entity_id) {
    throw new Error(`AuditLog.record missing required fields: event_type=${event_type} entity_type=${entity_type} entity_id=${entity_id}`);
  }
  const db = getDb();
  const tx = db.transaction((row) => {
    _ensureStmt().run({
      timestamp: timestamp || nowMs(),
      event_type,
      entity_type,
      entity_id,
      severity: SEVERITY[severity] || severity,
      reason: reason ? String(reason) : null,
      details: details ? (typeof details === 'string' ? details : JSON.stringify(details)) : null,
      worker_id,
      release_id,
    });
  });
  const out = tx({});
  return out;
}

function list({ limit = 200, offset = 0, since = null, until = null, event_type = null, entity_type = null, entity_id = null, severity = null, release_id = null } = {}) {
  const db = getDb();
  const conds = [];
  const params = {};
  if (since != null) { conds.push('timestamp >= @since'); params.since = since; }
  if (until != null) { conds.push('timestamp <= @until'); params.until = until; }
  if (event_type) { conds.push('event_type = @event_type'); params.event_type = event_type; }
  if (entity_type) { conds.push('entity_type = @entity_type'); params.entity_type = entity_type; }
  if (entity_id) { conds.push('entity_id = @entity_id'); params.entity_id = entity_id; }
  if (severity) { conds.push('severity = @severity'); params.severity = severity; }
  if (release_id) { conds.push('release_id = @release_id'); params.release_id = release_id; }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const sql = `SELECT * FROM events ${where} ORDER BY timestamp DESC, id DESC LIMIT @limit OFFSET @offset`;
  return db.prepare(sql).all({ ...params, limit: Number(limit), offset: Number(offset) });
}

function forEntity(entity_type, entity_id, limit = 100) {
  return list({ entity_type, entity_id, limit });
}

function timeline({ limit = 200, since = null } = {}) {
  const db = getDb();
  const sinceCond = since ? 'AND e.timestamp >= @since' : '';
  const sql = `
    SELECT e.*,
           r.version AS release_version
    FROM events e
    LEFT JOIN releases r ON r.id = e.release_id
    WHERE 1=1 ${sinceCond}
    ORDER BY e.timestamp DESC, e.id DESC
    LIMIT @limit
  `;
  return db.prepare(sql).all({ limit: Number(limit), since });
}

module.exports = { SEVERITY, TYPES, record, list, forEntity, timeline };
