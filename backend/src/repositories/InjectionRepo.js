const { getDb } = require('../db');
const { nowMs } = require('../utils/time');

class InjectionRepo {
  constructor() { this.db = getDb(); }
  insert({ type, target, params = null, injected_by = 'operator' }) {
    return this.db.prepare(`
      INSERT INTO failure_injections (type, target, params, is_active, injected_at, injected_by)
      VALUES (?, ?, ?, 1, ?, ?)
    `).run(type, target, params != null ? JSON.stringify(params) : null, nowMs(), injected_by);
  }
  listActive() { return this.db.prepare('SELECT * FROM failure_injections WHERE is_active = 1 ORDER BY injected_at DESC').all(); }
  list() { return this.db.prepare('SELECT * FROM failure_injections ORDER BY injected_at DESC LIMIT 200').all(); }
  getActiveForTarget(type, target) {
    return this.db.prepare('SELECT * FROM failure_injections WHERE is_active = 1 AND type = ? AND target = ? ORDER BY injected_at DESC LIMIT 1').get(type, target);
  }
  resolve(id) { return this.db.prepare('UPDATE failure_injections SET is_active = 0, resolved_at = ? WHERE id = ?').run(nowMs(), id); }
  resolveByTypeTarget(type, target) { return this.db.prepare('UPDATE failure_injections SET is_active = 0, resolved_at = ? WHERE is_active = 1 AND type = ? AND target = ?').run(nowMs(), type, target); }
}

module.exports = InjectionRepo;
