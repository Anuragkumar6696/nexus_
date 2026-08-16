const { v4: uuidv4 } = require('uuid');

function newId(prefix) {
  return prefix ? `${prefix}-${uuidv4().slice(0, 8)}` : uuidv4();
}
function newWorkId() {
  return `w-${uuidv4().slice(0, 12)}`;
}
function newWorkerId(i) {
  return `worker-${i}`;
}
function newReleaseId() {
  return `rel-${uuidv4().slice(0, 8)}`;
}
module.exports = { newId, newWorkId, newWorkerId, newReleaseId, uuid: uuidv4 };
