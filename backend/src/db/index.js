const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const config = require('../config');

function resolveDbPath(dbPath) {
  const abs = path.isAbsolute(dbPath) ? dbPath : path.resolve(process.cwd(), dbPath);
  const dir = path.dirname(abs);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return abs;
}

let instance = null;

function getDb() {
  if (instance) return instance;
  const abs = resolveDbPath(config.dbPath);
  instance = new Database(abs);
  instance.pragma('journal_mode = WAL');
  instance.pragma('synchronous = FULL');
  instance.pragma('foreign_keys = ON');
  return instance;
}

function closeDb() {
  if (instance) {
    try { instance.close(); } catch (_) {}
    instance = null;
  }
}

function _rawResetForTest() {
  closeDb();
  instance = null;
}

module.exports = { getDb, closeDb, resolveDbPath, _rawResetForTest };
