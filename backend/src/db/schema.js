const { getDb } = require('./index');

const DDL = `
CREATE TABLE IF NOT EXISTS work_items (
    id              TEXT PRIMARY KEY,
    idempotency_key TEXT NOT NULL UNIQUE,
    type            TEXT NOT NULL,
    payload         TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'PENDING'
                    CHECK (status IN ('PENDING','PROCESSING','RETRYING','COMPLETED','DEAD')),
    attempts        INTEGER NOT NULL DEFAULT 0,
    max_attempts    INTEGER NOT NULL DEFAULT 5,
    assigned_to     TEXT,
    outcome         TEXT,
    last_error      TEXT,
    scheduled_at    INTEGER,
    processed_by    TEXT,
    release_version TEXT,
    created_at      INTEGER NOT NULL DEFAULT (strftime('%s','now')*1000),
    updated_at      INTEGER NOT NULL DEFAULT (strftime('%s','now')*1000),
    completed_at    INTEGER
);
CREATE INDEX IF NOT EXISTS idx_work_status     ON work_items(status);
CREATE INDEX IF NOT EXISTS idx_work_scheduled  ON work_items(scheduled_at) WHERE status IN ('PENDING','RETRYING');
CREATE INDEX IF NOT EXISTS idx_work_release    ON work_items(release_version);

CREATE TABLE IF NOT EXISTS workers (
    id                    TEXT PRIMARY KEY,
    status                TEXT NOT NULL DEFAULT 'STARTING'
                          CHECK (status IN ('STARTING','READY','BUSY','DEGRADED','FAILED','QUARANTINED','STOPPED')),
    current_work_id       TEXT,
    successful_jobs       INTEGER NOT NULL DEFAULT 0,
    failed_jobs           INTEGER NOT NULL DEFAULT 0,
    consecutive_failures  INTEGER NOT NULL DEFAULT 0,
    restart_count         INTEGER NOT NULL DEFAULT 0,
    last_heartbeat        INTEGER,
    last_success_at       INTEGER,
    health_reason         TEXT,
    slow_mode             INTEGER NOT NULL DEFAULT 0,
    slow_delay_ms         INTEGER NOT NULL DEFAULT 0,
    crash_mode            INTEGER NOT NULL DEFAULT 0,
    created_at            INTEGER NOT NULL DEFAULT (strftime('%s','now')*1000),
    updated_at            INTEGER NOT NULL DEFAULT (strftime('%s','now')*1000)
);

CREATE TABLE IF NOT EXISTS worker_attempts (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    work_id     TEXT NOT NULL,
    worker_id   TEXT NOT NULL,
    attempt_num INTEGER NOT NULL,
    started_at  INTEGER NOT NULL,
    finished_at INTEGER,
    outcome     TEXT CHECK (outcome IN ('SUCCESS','FAILURE','CRASH','TIMEOUT')),
    error_msg   TEXT,
    duration_ms INTEGER
);
CREATE INDEX IF NOT EXISTS idx_attempts_work   ON worker_attempts(work_id);
CREATE INDEX IF NOT EXISTS idx_attempts_worker ON worker_attempts(worker_id);

CREATE TABLE IF NOT EXISTS processed_work (
    work_id      TEXT NOT NULL PRIMARY KEY,
    worker_id    TEXT NOT NULL,
    outcome_hash TEXT NOT NULL,
    result_json  TEXT NOT NULL,
    created_at   INTEGER NOT NULL DEFAULT (strftime('%s','now')*1000)
);

CREATE TABLE IF NOT EXISTS releases (
    id               TEXT PRIMARY KEY,
    version          TEXT NOT NULL UNIQUE,
    created_at       INTEGER NOT NULL DEFAULT (strftime('%s','now')*1000),
    deployed_at      INTEGER,
    status           TEXT NOT NULL DEFAULT 'DRAFT'
                     CHECK (status IN ('DRAFT','DEPLOYING','ACTIVE','ROLLED_BACK','FAILED','BAD')),
    previous_version TEXT,
    rollback_target  TEXT,
    is_active        INTEGER NOT NULL DEFAULT 0,
    reason           TEXT,
    config_json      TEXT,
    updated_at       INTEGER NOT NULL DEFAULT (strftime('%s','now')*1000)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_single_active_release ON releases(is_active) WHERE is_active = 1;

CREATE TABLE IF NOT EXISTS events (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    timestamp   INTEGER NOT NULL DEFAULT (strftime('%s','now')*1000),
    event_type  TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id   TEXT NOT NULL,
    severity    TEXT NOT NULL DEFAULT 'INFO'
                CHECK (severity IN ('DEBUG','INFO','WARN','ERROR','CRITICAL')),
    reason      TEXT,
    details     TEXT,
    worker_id   TEXT,
    release_id  TEXT
);
CREATE INDEX IF NOT EXISTS idx_events_time     ON events(timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_events_type     ON events(event_type);
CREATE INDEX IF NOT EXISTS idx_events_entity   ON events(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_events_severity ON events(severity);

CREATE TABLE IF NOT EXISTS cache_entries (
    cache_key       TEXT PRIMARY KEY,
    source_of_truth TEXT NOT NULL DEFAULT 'DB',
    value           TEXT NOT NULL,
    db_value        TEXT,
    created_at      INTEGER NOT NULL DEFAULT (strftime('%s','now')*1000),
    updated_at      INTEGER NOT NULL DEFAULT (strftime('%s','now')*1000),
    stale_after_sec INTEGER NOT NULL DEFAULT 30
);

CREATE TABLE IF NOT EXISTS failure_injections (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    type          TEXT NOT NULL,
    target        TEXT NOT NULL,
    params        TEXT,
    is_active     INTEGER NOT NULL DEFAULT 1,
    injected_at   INTEGER NOT NULL DEFAULT (strftime('%s','now')*1000),
    resolved_at   INTEGER,
    injected_by   TEXT NOT NULL DEFAULT 'operator'
);
CREATE INDEX IF NOT EXISTS idx_injections_active ON failure_injections(is_active) WHERE is_active = 1;

CREATE TABLE IF NOT EXISTS metrics_snapshots (
    bucket_start       INTEGER PRIMARY KEY,
    jobs_accepted      INTEGER NOT NULL DEFAULT 0,
    jobs_completed     INTEGER NOT NULL DEFAULT 0,
    jobs_failed        INTEGER NOT NULL DEFAULT 0,
    retries_scheduled  INTEGER NOT NULL DEFAULT 0,
    jobs_dead          INTEGER NOT NULL DEFAULT 0,
    queue_depth        INTEGER NOT NULL DEFAULT 0,
    backlog_age_max_ms INTEGER NOT NULL DEFAULT 0,
    worker_failures    INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS incidents (
    id                  TEXT PRIMARY KEY,
    title               TEXT NOT NULL,
    started_at          INTEGER NOT NULL,
    ended_at            INTEGER,
    status              TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','RESOLVED')),
    suspected_release   TEXT,
    affected_count      INTEGER NOT NULL DEFAULT 0,
    nexus_action        TEXT,
    investigate_first   TEXT,
    details             TEXT,
    created_at          INTEGER NOT NULL DEFAULT (strftime('%s','now')*1000)
);
CREATE INDEX IF NOT EXISTS idx_incidents_status ON incidents(status);
`;

function initSchema() {
  const db = getDb();
  db.exec(DDL);
}

module.exports = { initSchema, DDL };
