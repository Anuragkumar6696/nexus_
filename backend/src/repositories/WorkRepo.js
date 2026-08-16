const { getDb } = require('../db');
const { nowMs } = require('../utils/time');

class WorkRepo {
  constructor() { this.db = getDb(); }

  insert({ id, idempotency_key, type, payload, max_attempts, release_version }) {
    const ts = nowMs();
    return this.db.prepare(`
      INSERT INTO work_items (id, idempotency_key, type, payload, status, attempts, max_attempts, scheduled_at, release_version, created_at, updated_at)
      VALUES (@id, @idempotency_key, @type, @payload, 'PENDING', 0, @max_attempts, @scheduled_at, @release_version, @created_at, @updated_at)
    `).run({
      id, idempotency_key: idempotency_key || id, type, payload: typeof payload === 'string' ? payload : JSON.stringify(payload),
      max_attempts, scheduled_at: ts, release_version: release_version || null,
      created_at: ts, updated_at: ts,
    });
  }

  getById(id) {
    return this.db.prepare('SELECT * FROM work_items WHERE id = ?').get(id);
  }

  getByIdempotencyKey(key) {
    return this.db.prepare('SELECT * FROM work_items WHERE idempotency_key = ?').get(key);
  }

  list({ status = null, release = null, worker = null, limit = 100, offset = 0 } = {}) {
    const conds = []; const params = {};
    if (status) { conds.push('status = @status'); params.status = status; }
    if (release) { conds.push('release_version = @release'); params.release = release; }
    if (worker) { conds.push('assigned_to = @worker'); params.worker = worker; }
    const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    return this.db.prepare(`SELECT * FROM work_items ${where} ORDER BY COALESCE(scheduled_at, created_at) ASC LIMIT @limit OFFSET @offset`).all({ ...params, limit, offset });
  }

  countByStatus() {
    const rows = this.db.prepare(`SELECT status, COUNT(*) AS c FROM work_items GROUP BY status`).all();
    const out = { PENDING: 0, PROCESSING: 0, RETRYING: 0, COMPLETED: 0, DEAD: 0 };
    for (const r of rows) out[r.status] = r.c;
    return out;
  }

  oldestPendingCreated() {
    const r = this.db.prepare(`SELECT MIN(created_at) AS m FROM work_items WHERE status IN ('PENDING','RETRYING','PROCESSING')`).get();
    return r?.m || null;
  }

  assign(id, workerId, newStatus = 'PROCESSING') {
    return this.db.prepare(`
      UPDATE work_items SET status = ?, assigned_to = ?, attempts = attempts + 1, updated_at = ? WHERE id = ?
    `).run(newStatus, workerId, nowMs(), id);
  }

  updateStatus(id, newStatus, { scheduled_at = null, last_error = null, outcome = null, processed_by = null } = {}) {
    const ts = nowMs();
    const fields = ['status = ?', 'updated_at = ?'];
    const args = [newStatus, ts];
    if (scheduled_at != null) { fields.push('scheduled_at = ?'); args.push(scheduled_at); }
    if (last_error != null) { fields.push('last_error = ?'); args.push(last_error); } else if (last_error === null) { fields.push('last_error = NULL'); }
    if (outcome != null) { fields.push('outcome = ?'); args.push(typeof outcome === 'string' ? outcome : JSON.stringify(outcome)); fields.push('completed_at = ?'); args.push(ts); }
    if (processed_by != null) { fields.push('processed_by = ?'); args.push(processed_by); }
    fields.push('assigned_to = NULL');
    args.push(id);
    return this.db.prepare(`UPDATE work_items SET ${fields.join(', ')} WHERE id = ?`).run(...args);
  }

  dequeueDue(now, limit = 10) {
    return this.db.prepare(`
      SELECT * FROM work_items
      WHERE status IN ('PENDING','RETRYING')
        AND (scheduled_at IS NULL OR scheduled_at <= ?)
      ORDER BY COALESCE(scheduled_at, created_at) ASC
      LIMIT ?
    `).all(now, limit);
  }

  resetInFlightToRetryable(tombstoneIds, cutoffTs) {
    return this.db.prepare(`
      UPDATE work_items SET status = 'RETRYING', scheduled_at = ?, assigned_to = NULL, last_error = 'Worker recovery: backend restart reassigned', updated_at = ?
      WHERE status = 'PROCESSING' AND assigned_to IN (SELECT value FROM json_each(?))
    `).run(cutoffTs, nowMs(), JSON.stringify(tombstoneIds));
  }

  resetAllInFlightToRetryable(cutoffTs) {
    return this.db.prepare(`
      UPDATE work_items SET status = 'RETRYING', scheduled_at = ?, assigned_to = NULL, last_error = 'Boot recovery: runtime destroyed, PROCESSING work re-queued', updated_at = ?
      WHERE status = 'PROCESSING'
    `).run(cutoffTs, nowMs());
  }
}

module.exports = WorkRepo;
