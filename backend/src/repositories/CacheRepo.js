const { getDb } = require('../db');
const { nowMs } = require('../utils/time');

class CacheRepo {
  constructor() { this.db = getDb(); }
  upsert({ cache_key, value, db_value = null, source_of_truth = 'DB', stale_after_sec = 30 }) {
    const ts = nowMs();
    const existing = this.db.prepare('SELECT cache_key FROM cache_entries WHERE cache_key = ?').get(cache_key);
    if (existing) {
      this.db.prepare(`UPDATE cache_entries SET value = ?, db_value = ?, source_of_truth = ?, updated_at = ?, stale_after_sec = ? WHERE cache_key = ?`)
        .run(JSON.stringify(value), db_value != null ? JSON.stringify(db_value) : null, source_of_truth, ts, stale_after_sec, cache_key);
    } else {
      this.db.prepare(`INSERT INTO cache_entries (cache_key, value, db_value, source_of_truth, created_at, updated_at, stale_after_sec) VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(cache_key, JSON.stringify(value), db_value != null ? JSON.stringify(db_value) : null, source_of_truth, ts, ts, stale_after_sec);
    }
    return this.get(cache_key);
  }
  get(key) { return this.db.prepare('SELECT * FROM cache_entries WHERE cache_key = ?').get(key); }
  list() { return this.db.prepare('SELECT * FROM cache_entries').all(); }
  summary() {
    const all = this.list();
    const ts = nowMs();
    let stale = 0, disagreement = 0;
    for (const c of all) {
      const ageSec = (ts - c.updated_at) / 1000;
      if (ageSec > c.stale_after_sec) stale++;
      if (c.db_value != null && c.value !== c.db_value) disagreement++;
    }
    return { total: all.length, stale, disagreement };
  }
  remove(key) { return this.db.prepare('DELETE FROM cache_entries WHERE cache_key = ?').run(key); }
}

module.exports = CacheRepo;
