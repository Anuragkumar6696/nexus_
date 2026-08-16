const { getDb } = require('../db');

class AttemptRepo {
  constructor() { this.db = getDb(); }
  insert({ work_id, worker_id, attempt_num, started_at }) {
    return this.db.prepare(`
      INSERT INTO worker_attempts (work_id, worker_id, attempt_num, started_at)
      VALUES (?, ?, ?, ?)
    `).run(work_id, worker_id, attempt_num, started_at);
  }
  finalize(id, { outcome, error_msg = null, duration_ms = null }) {
    return this.db.prepare(`
      UPDATE worker_attempts SET finished_at = CAST(strftime('%s','now')*1000 AS INTEGER), outcome = ?, error_msg = ?, duration_ms = ?
      WHERE id = ?
    `).run(outcome, error_msg, duration_ms, id);
  }
  forWork(workId) {
    return this.db.prepare('SELECT * FROM worker_attempts WHERE work_id = ? ORDER BY attempt_num ASC, id ASC').all(workId);
  }
  forWorker(workerId, limit = 100) {
    return this.db.prepare('SELECT * FROM worker_attempts WHERE worker_id = ? ORDER BY id DESC LIMIT ?').all(workerId, limit);
  }
  lastAttemptForWork(work_id) {
    return this.db.prepare('SELECT * FROM worker_attempts WHERE work_id = ? ORDER BY id DESC LIMIT 1').get(work_id);
  }
}

module.exports = AttemptRepo;
