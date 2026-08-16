const crypto = require('crypto');

function sha256(str) {
  return crypto.createHash('sha256').update(String(str || '')).digest('hex');
}
function deterministicOutcomeHash(workId, result) {
  const payload = `${workId}|${JSON.stringify(result || null)}`;
  return sha256(payload).slice(0, 32);
}
module.exports = { sha256, deterministicOutcomeHash };
