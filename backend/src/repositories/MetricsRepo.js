const { getDb } = require('../db');

class MetricsRepo {
  constructor() { this.db = getDb(); }
  upsertBucket(bucket_start, patch) {
    const existing = this.db.prepare('SELECT * FROM metrics_snapshots WHERE bucket_start = ?').get(bucket_start);
    if (!existing) {
      return this.db.prepare(`
        INSERT INTO metrics_snapshots (bucket_start, jobs_accepted, jobs_completed, jobs_failed, retries_scheduled, jobs_dead, queue_depth, backlog_age_max_ms, worker_failures)
        VALUES (?, 0,0,0,0,0,0,0,0)
      `).run(bucket_start);
    }
    const parts = []; const args = [];
    for (const [k, v] of Object.entries(patch || {})) {
      if (k === 'bucket_start') continue;
      if (typeof v === 'number') { parts.push(`${k} = ${k} + ?`); args.push(v); }
    }
    if (parts.length) { args.push(bucket_start); return this.db.prepare(`UPDATE metrics_snapshots SET ${parts.join(', ')} WHERE bucket_start = ?`).run(...args); }
    return { changes: 0 };
  }
  recentBuckets(n = 10) {
    return this.db.prepare('SELECT * FROM metrics_snapshots ORDER BY bucket_start DESC LIMIT ?').all(n);
  }
  lastBucket() { return this.db.prepare('SELECT * FROM metrics_snapshots ORDER BY bucket_start DESC LIMIT 1').get(); }
}

module.exports = MetricsRepo;
