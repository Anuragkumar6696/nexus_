const { getDb } = require('../db');
const { nowMs } = require('../utils/time');

class WorkerRepo {
  constructor() { this.db = getDb(); }

  upsert(id) {
    const ts = nowMs();
    const existing = this.db.prepare('SELECT * FROM workers WHERE id = ?').get(id);
    if (existing) return existing;
    this.db.prepare(`
      INSERT INTO workers (id, status, last_heartbeat, created_at, updated_at)
      VALUES (?, 'STARTING', ?, ?, ?)
    `).run(id, ts, ts, ts);
    return this.db.prepare('SELECT * FROM workers WHERE id = ?').get(id);
  }

  getById(id) { return this.db.prepare('SELECT * FROM workers WHERE id = ?').get(id); }

  list() { return this.db.prepare('SELECT * FROM workers ORDER BY id ASC').all(); }

  updateStatus(id, newStatus, { health_reason = null, restart_count_inc = false, current_work_id = undefined, bump_success = false, bump_failed = false, consecutive_increment = null, consecutive_reset = false } = {}) {
    const ts = nowMs();
    const fields = ['status = ?', 'updated_at = ?'];
    const args = [newStatus, ts];
    if (restart_count_inc) fields.push('restart_count = restart_count + 1');
    if (health_reason != null) { fields.push('health_reason = ?'); args.push(health_reason); }
    if (current_work_id !== undefined) { fields.push('current_work_id = ?'); args.push(current_work_id); }
    if (bump_success) { fields.push('successful_jobs = successful_jobs + 1'); fields.push('last_success_at = ?'); args.push(ts); }
    if (bump_failed) fields.push('failed_jobs = failed_jobs + 1');
    if (consecutive_increment === true) fields.push('consecutive_failures = consecutive_failures + 1');
    if (consecutive_increment === false) fields.push('consecutive_failures = 0');
    if (consecutive_reset) fields.push('consecutive_failures = 0');
    args.push(id);
    return this.db.prepare(`UPDATE workers SET ${fields.join(', ')} WHERE id = ?`).run(...args);
  }

  setCurrentWork(id, workId) {
    return this.db.prepare('UPDATE workers SET current_work_id = ?, updated_at = ? WHERE id = ?').run(workId, nowMs(), id);
  }

  heartbeat(id) {
    return this.db.prepare('UPDATE workers SET last_heartbeat = ?, updated_at = ? WHERE id = ?').run(nowMs(), nowMs(), id);
  }

  listReady() {
    return this.db.prepare(`
      SELECT * FROM workers
      WHERE status IN ('READY','BUSY','DEGRADED')
      ORDER BY consecutive_failures ASC, successful_jobs DESC
    `).all();
  }

  listTimedOut(cutoff) {
    return this.db.prepare(`SELECT * FROM workers WHERE status NOT IN ('STOPPED','QUARANTINED','FAILED') AND (last_heartbeat IS NULL OR last_heartbeat < ?)`).all(cutoff);
  }

  setCrashMode(id, on) {
    return this.db.prepare('UPDATE workers SET crash_mode = ?, updated_at = ? WHERE id = ?').run(on ? 1 : 0, nowMs(), id);
  }

  setSlowMode(id, on, delayMs = 1000) {
    return this.db.prepare('UPDATE workers SET slow_mode = ?, slow_delay_ms = ?, updated_at = ? WHERE id = ?').run(on ? 1 : 0, on ? delayMs : 0, nowMs(), id);
  }

  setQuarantine(id, reason) {
    return this.db.prepare(`UPDATE workers SET status = 'QUARANTINED', health_reason = ?, current_work_id = NULL, updated_at = ? WHERE id = ?`).run(reason, nowMs(), id);
  }

  counters() {
    const rows = this.db.prepare('SELECT status, COUNT(*) AS c FROM workers GROUP BY status').all();
    const out = { STARTING:0, READY:0, BUSY:0, DEGRADED:0, FAILED:0, QUARANTINED:0, STOPPED:0 };
    for (const r of rows) out[r.status] = r.c;
    return out;
  }
}

module.exports = WorkerRepo;
