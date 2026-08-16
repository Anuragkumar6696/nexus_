const { getDb } = require('../db');
const { nowMs } = require('../utils/time');

class ReleaseRepo {
  constructor() { this.db = getDb(); }
  insert({ id, version, reason, config_json }) {
    return this.db.prepare(`
      INSERT INTO releases (id, version, status, reason, config_json, created_at)
      VALUES (?, ?, 'DRAFT', ?, ?, ?)
    `).run(id, version, reason || null, config_json ? JSON.stringify(config_json) : null, nowMs());
  }
  getById(id) { return this.db.prepare('SELECT * FROM releases WHERE id = ?').get(id); }
  getByVersion(version) { return this.db.prepare('SELECT * FROM releases WHERE version = ?').get(version); }
  getActive() { return this.db.prepare('SELECT * FROM releases WHERE is_active = 1 LIMIT 1').get(); }
  list() { return this.db.prepare('SELECT * FROM releases ORDER BY created_at DESC').all(); }
  deploy(id) {
    const ts = nowMs();
    const rel = this.getById(id);
    if (!rel) throw new Error('release not found');
    return this.db.transaction(() => {
      const prev = this.db.prepare('SELECT version FROM releases WHERE is_active = 1 ORDER BY id DESC LIMIT 1').get();
      this.db.prepare('UPDATE releases SET is_active = 0, status = CASE WHEN status = \'ACTIVE\' THEN \'ROLLED_BACK\' ELSE status END, updated_at = ? WHERE is_active = 1').run(ts);
      this.db.prepare(`
        UPDATE releases
        SET is_active = 1, status = 'ACTIVE', deployed_at = ?,
            previous_version = CASE WHEN previous_version IS NULL THEN ? ELSE previous_version END,
            rollback_target = CASE WHEN rollback_target IS NULL THEN ? ELSE rollback_target END,
            updated_at = ?
        WHERE id = ?
      `).run(ts, prev?.version || null, prev?.version || null, ts, id);
      return this.getById(id);
    })();
  }
  rollbackActive() {
    const ts = nowMs();
    const active = this.getActive();
    if (!active) throw new Error('No active release');
    if (!active.rollback_target) throw new Error('No rollback target configured');
    const target = this.getByVersion(active.rollback_target);
    if (!target) throw new Error('Rollback target release does not exist');
    return this.db.transaction(() => {
      this.db.prepare(`UPDATE releases SET is_active = 0, status = 'ROLLED_BACK', updated_at = ? WHERE id = ?`).run(ts, active.id);
      this.db.prepare(`UPDATE releases SET is_active = 1, status = 'ACTIVE', deployed_at = ?, updated_at = ? WHERE id = ?`).run(ts, ts, target.id);
      return { from: active.version, to: target.version, target };
    })();
  }
  markBad(id) {
    return this.db.prepare(`UPDATE releases SET status = 'BAD', updated_at = ? WHERE id = ?`).run(nowMs(), id);
  }
}

module.exports = ReleaseRepo;
