const test = require('node:test');
const assert = require('node:assert/strict');
const { buildHarness } = require('./helpers/testHarness');

test('T-11: Stale cache entry (age > stale_after_sec) → clearly labelled STALE, age shown, CACHE_STALE event', async () => {
  const h = buildHarness();
  try {
    h.services.cacheService.set('inventory:SKU-900', { qty: 5 }, { stale_after_sec: 1, db_value: { qty: 5 } });
    await h.sleep(1200);
    const v = h.services.cacheService.get('inventory:SKU-900');
    assert.equal(v.status, 'STALE', 'old entry labelled STALE, not FRESH');
    assert.ok(v.age_seconds >= 1, `age_seconds ${v.age_seconds} clearly above stale threshold`);
    const events = h.AuditLog.list({ event_type: 'CACHE_STALE' });
    assert.ok(events.some(e => e.entity_id === 'cache:inventory:SKU-900'), 'CACHE_STALE event emitted');
    const fresh = h.services.cacheService.set('inventory:SKU-FRESH', { qty: 1 }, { stale_after_sec: 600 });
    const freshGet = h.services.cacheService.get('inventory:SKU-FRESH');
    assert.equal(freshGet.status, 'FRESH', 'recent entry correctly FRESH');
    assert.ok(freshGet.age_seconds < 10, 'age small on fresh entry');
  } finally { h.cleanup(); }
});
