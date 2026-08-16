const test = require('node:test');
const assert = require('node:assert/strict');
const { buildHarness } = require('./helpers/testHarness');

test('T-10: Cache value disagrees with stored db_value → DATA_DISAGREEMENT event + endpoint reports disagreement:true', async () => {
  const h = buildHarness();
  try {
    h.services.cacheService.set('inventory:SKU-100', { qty: 53, source: 'cache' }, {
      db_value: { qty: 50, source: 'db' }, source_of_truth: 'DB', stale_after_sec: 60,
    });
    const v = h.services.cacheService.get('inventory:SKU-100');
    assert.equal(v.disagreement, true, 'disagreement flag set on read');
    assert.equal(v.source_of_truth, 'DB', 'owner of truth recorded');
    assert.equal(v.value.qty, 53, 'cache value returned');
    assert.equal(v.db_value.qty, 50, 'db value returned alongside');
    const events = h.AuditLog.list({ event_type: 'DATA_DISAGREEMENT' });
    assert.ok(events.some(e => e.entity_id === 'cache:inventory:SKU-100'), 'DATA_DISAGREEMENT event in audit log');
    const summary = h.services.cacheService.summary();
    assert.ok(summary.disagreement >= 1, 'disagreement count in summary reflects it');
  } finally { h.cleanup(); }
});
