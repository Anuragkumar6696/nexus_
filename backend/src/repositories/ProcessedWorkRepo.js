const { getDb } = require('../db');

class ProcessedWorkRepo {
  constructor() { this.db = getDb(); }
  insert({ work_id, worker_id, outcome_hash, result_json }) {
    return this.db.prepare(`
      INSERT OR IGNORE INTO processed_work (work_id, worker_id, outcome_hash, result_json)
      VALUES (?, ?, ?, ?)
    `).run(work_id, worker_id, outcome_hash, typeof result_json === 'string' ? result_json : JSON.stringify(result_json));
  }
  getByWorkId(work_id) {
    return this.db.prepare('SELECT * FROM processed_work WHERE work_id = ?').get(work_id);
  }
  exists(work_id) {
    return !!this.db.prepare('SELECT 1 FROM processed_work WHERE work_id = ?').get(work_id);
  }
}

module.exports = ProcessedWorkRepo;
