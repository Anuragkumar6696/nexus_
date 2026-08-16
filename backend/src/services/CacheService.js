const config = require('../config');
const { nowMs } = require('../utils/time');
const CacheRepo = require('../repositories/CacheRepo');
const AuditLog = require('../events/AuditLog');

class CacheService {
  constructor() {
    this.cacheRepo = new CacheRepo();
  }
  set(cache_key, value, { db_value = null, source_of_truth = 'DB', stale_after_sec = null } = {}) {
    return this.cacheRepo.upsert({
      cache_key, value, db_value, source_of_truth,
      stale_after_sec: stale_after_sec ?? config.cache.defaultStaleSec,
    });
  }
  get(key) {
    const c = this.cacheRepo.get(key);
    if (!c) return null;
    const ageSec = (nowMs() - c.updated_at) / 1000;
    const stale = ageSec > c.stale_after_sec;
    let disagreement = false;
    if (c.db_value != null && c.value !== c.db_value) {
      disagreement = true;
      AuditLog.record({
        event_type: AuditLog.TYPES.DATA_DISAGREEMENT, entity_type: 'DEPENDENCY', entity_id: `cache:${key}`,
        severity: AuditLog.SEVERITY.WARN,
        reason: `Cached value ≠ source_of_truth (${c.source_of_truth})`,
        details: { cache_value: c.value, db_value: c.db_value, source_of_truth: c.source_of_truth, age_sec: +ageSec.toFixed(1) },
      });
    }
    if (stale) {
      AuditLog.record({
        event_type: AuditLog.TYPES.CACHE_STALE, entity_type: 'DEPENDENCY', entity_id: `cache:${key}`,
        severity: AuditLog.SEVERITY.INFO,
        reason: `Cache entry older than stale_after_sec=${c.stale_after_sec}`,
        details: { age_sec: +ageSec.toFixed(1), stale_after_sec: c.stale_after_sec },
      });
    }
    return {
      cache_key: c.cache_key,
      value: JSON.parse(c.value),
      db_value: c.db_value != null ? JSON.parse(c.db_value) : null,
      source_of_truth: c.source_of_truth,
      age_seconds: +ageSec.toFixed(2),
      stale_after_sec: c.stale_after_sec,
      status: stale ? 'STALE' : 'FRESH',
      disagreement,
      updated_at: c.updated_at,
    };
  }
  list() {
    return this.cacheRepo.list().map(c => {
      const ageSec = (nowMs() - c.updated_at) / 1000;
      return {
        cache_key: c.cache_key,
        age_seconds: +ageSec.toFixed(2),
        stale_after_sec: c.stale_after_sec,
        status: ageSec > c.stale_after_sec ? 'STALE' : 'FRESH',
        disagreement: c.db_value != null && c.value !== c.db_value,
      };
    });
  }
  summary() { return this.cacheRepo.summary(); }
  remove(key) { return this.cacheRepo.remove(key); }
  seedInventoryExample() {
    const db_value = { sku: 'SKU-100', qty: 50, source: 'database' };
    const cache_value = { sku: 'SKU-100', qty: 53, source: 'cache' };
    return [
      this.set('inventory:SKU-100', cache_value, { db_value, source_of_truth: 'DB', stale_after_sec: 15 }),
      this.set('inventory:SKU-200', { sku: 'SKU-200', qty: 5, source: 'db+sources_match' }, { stale_after_sec: 45 }),
    ];
  }
}

module.exports = CacheService;
