# NEXUS Engineering Challenge — Implementation Plan

> Author: Senior Backend/Platform Engineer
> Project: NEXUS — Local Reliability & Control Platform
> Status: PHASE 0 — Architecture & Planning Complete

---

## 1. REQUIREMENTS MAPPING

### CORE (R-01 through R-07) — Implement Deeply & Correctly

| Req | Description | Priority | Technical Approach |
|-----|-------------|----------|---------------------|
| R-01 | Durable Accepted Work | P0 | SQLite WAL mode; synchronous write before HTTP 202; fsync on commit; write-ahead log semantics |
| R-02 | Terminal Outcomes / State Machine | P0 | Explicit states: PENDING, PROCESSING, RETRYING, COMPLETED, DEAD. State transition table enforced by DB CHECK constraints + service-layer validation. |
| R-03 | Idempotency / Duplicate Work | P0 | `idempotency_key` on every work item; `processed_work` table stores (worker_id, work_id, outcome_hash) triple; dedup check before side-effect |
| R-04 | Bounded Retries | P0 | `max_attempts=5` default; `attempts` column persisted; exponential backoff: `base_delay * 2^(attempt-1)` (capped at 60s); terminal DEAD state |
| R-05 | Audit / History | P0 | Central `events` table (append-only); every state change → INSERT event with {what, when, why, who, action}; monotonic id + timestamp |
| R-06 | One-Click Rollback | P0 | `releases` table with active/previous/rollback_target; single active release enforced (UNIQUE partial index); rollback = swap + audit |
| R-07 | Release↔Failure Correlation | P0 | Incident detector joins events on time window; releases tagged with post-deploy failure-rate delta; dashboard shows "Suspected Release" |

### EXPECTED (R-08 through R-12) — After Core Stabilizes

| Req | Description | Priority | Technical Approach |
|-----|-------------|----------|---------------------|
| R-08 | Data Disagreement Detection | P1 | Dual-source fetcher (DB vs cache); compare with tolerance; emit DATA_DISAGREEMENT event; UI banner |
| R-09 | Cache Age & Freshness | P1 | `cache_entries` with `created_at`, `stale_after_seconds`; every cache read → compute age + status (FRESH/STALE); UI labels stale data |
| R-10 | Graceful Degradation | P1 | Circuit breaker per dependency; health API reports partial availability; `degraded_dependencies[]` in health payload |
| R-11 | Controlled Backlog Recovery | P1 | Token bucket: `recovery_rate` ramp-up (10 → 20 → 30 jobs/sec); concurrency limit per worker; backpressure signals |
| R-12 | 90-Second Operator Understanding | P1 | Incident-oriented overview: {What's wrong, When started, What changed, What affected, NEXUS action, Investigate first} |

### EXTENDED (R-13 through R-15) — If Time Permits

| Req | Description | Priority | Technical Approach |
|-----|-------------|----------|---------------------|
| R-13 | Correct Event Ordering | P2 | Monotonic counter + Lamport timestamp; UI displays "approximate order" when causal chain unprovable |
| R-14 | Explain Belief/State | P2 | `worker_beliefs` derived view: {belief, reason, age, what_would_change}; endpoint `/api/workers/:id/belief` |
| R-15 | Failure Injection | P2 | Simulated failures via `failure_injections` table + runtime hooks: crash/kill/slow worker, duplicate work, bad release, dependency break |

---

## 2. ARCHITECTURE OVERVIEW

```
┌─────────────────────────────────────────────────────────────────────┐
│                          NEXUS PLATFORM                              │
│                                                                     │
│  ┌────────────────┐     ┌──────────────┐     ┌─────────────────┐   │
│  │  Express API   │────▶│   Services   │────▶│  Repositories   │   │
│  │   (REST)       │     │  (Business)  │     │   (SQLite)      │   │
│  └────────┬───────┘     └──────┬───────┘     └────────┬────────┘   │
│           │                    │                      │            │
│           ▼                    ▼                      ▼            │
│  ┌─────────────────────────────────────────────────────────────┐   │
│  │                    SQLite (Persistent)                       │   │
│  │  work_items │ workers │ attempts │ releases │ events │ ...   │   │
│  └─────────────────────────────────────────────────────────────┘   │
│                                                                     │
│  ┌─────────────────────────────────────────────────────────────┐   │
│  │                 In-Memory Runtime (Ephemeral)                │   │
│  │                                                             │   │
│  │  ┌─────────────┐  ┌──────────────────┐  ┌───────────────┐  │   │
│  │  │  Workers    │  │  Retry Scheduler │  │  Incident Det.│  │   │
│  │  │  (Simulated)│  │  (Event Loop)    │  │  (Poller)     │  │   │
│  │  └─────────────┘  └──────────────────┘  └───────────────┘  │   │
│  │                                                             │   │
│  │  ┌──────────────────┐  ┌────────────────────────────┐     │   │
│  │  │ Failure Injector │  │ Backlog Recovery (Tokens)  │     │   │
│  │  └──────────────────┘  └────────────────────────────┘     │   │
│  └─────────────────────────────────────────────────────────────┘   │
│                                                                     │
│  ┌─────────────────────────────────────────────────────────────┐   │
│  │                    Audit (Append-Only)                       │   │
│  │   Every mutating action → INSERT INTO events                │   │
│  └─────────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────────┘
```

### Design Principles
1. **Persistence First**: No accepted work lives only in RAM. Every mutation writes to SQLite BEFORE HTTP response.
2. **Recoverable State**: On boot, rebuild runtime state FROM the DB (not the other way).
3. **Explicit State Machines**: Valid transitions enumerated; invalid ones rejected.
4. **Audit Everywhere**: Every automatic action → append audit event with reason.
5. **Offline Only**: Zero external dependencies; single Node.js process + single SQLite file.

---

## 3. DATABASE DESIGN (SQLite)

### 3.1 Core Tables

```sql
-- ============================================================
-- WORK ITEMS — Durable queue of accepted work
-- ============================================================
CREATE TABLE work_items (
    id              TEXT PRIMARY KEY,           -- UUID v4
    idempotency_key TEXT NOT NULL UNIQUE,       -- caller-provided or same as id
    type            TEXT NOT NULL,              -- e.g., "inventory_update", "order_process"
    payload         TEXT NOT NULL,              -- JSON
    status          TEXT NOT NULL DEFAULT 'PENDING'
                    CHECK (status IN (
                        'PENDING','PROCESSING','RETRYING',
                        'COMPLETED','DEAD'
                    )),
    attempts        INTEGER NOT NULL DEFAULT 0,
    max_attempts    INTEGER NOT NULL DEFAULT 5,
    assigned_to     TEXT REFERENCES workers(id),
    outcome         TEXT,                        -- JSON result on COMPLETED
    last_error      TEXT,                        -- last failure message
    scheduled_at    INTEGER,                     -- epoch ms (for retry scheduling)
    processed_by    TEXT,                        -- worker that completed
    release_version TEXT,                        -- release active when work accepted
    created_at      INTEGER NOT NULL DEFAULT (strftime('%s','now')*1000),
    updated_at      INTEGER NOT NULL DEFAULT (strftime('%s','now')*1000),
    completed_at    INTEGER
);
CREATE INDEX idx_work_status    ON work_items(status);
CREATE INDEX idx_work_scheduled ON work_items(scheduled_at) WHERE status IN ('PENDING','RETRYING');
CREATE INDEX idx_work_release   ON work_items(release_version);

-- ============================================================
-- WORKERS — Simulated local workers
-- ============================================================
CREATE TABLE workers (
    id                    TEXT PRIMARY KEY,      -- e.g., "worker-1"
    status                TEXT NOT NULL DEFAULT 'STARTING'
                          CHECK (status IN (
                              'STARTING','READY','BUSY','DEGRADED',
                              'FAILED','QUARANTINED','STOPPED'
                          )),
    current_work_id       TEXT REFERENCES work_items(id),
    successful_jobs       INTEGER NOT NULL DEFAULT 0,
    failed_jobs           INTEGER NOT NULL DEFAULT 0,
    consecutive_failures  INTEGER NOT NULL DEFAULT 0,
    restart_count         INTEGER NOT NULL DEFAULT 0,
    last_heartbeat        INTEGER,
    last_success_at       INTEGER,
    health_reason         TEXT,
    slow_mode             INTEGER NOT NULL DEFAULT 0,  -- 0/1 (failure injection)
    crash_mode            INTEGER NOT NULL DEFAULT 0,
    created_at            INTEGER NOT NULL DEFAULT (strftime('%s','now')*1000),
    updated_at            INTEGER NOT NULL DEFAULT (strftime('%s','now')*1000)
);

-- ============================================================
-- WORKER ATTEMPTS — Audit of every assignment/processing try
-- ============================================================
CREATE TABLE worker_attempts (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    work_id     TEXT NOT NULL REFERENCES work_items(id),
    worker_id   TEXT NOT NULL REFERENCES workers(id),
    attempt_num INTEGER NOT NULL,
    started_at  INTEGER NOT NULL,
    finished_at INTEGER,
    outcome     TEXT CHECK (outcome IN ('SUCCESS','FAILURE','CRASH','TIMEOUT')),
    error_msg   TEXT,
    duration_ms INTEGER
);
CREATE INDEX idx_attempts_work   ON worker_attempts(work_id);
CREATE INDEX idx_attempts_worker ON worker_attempts(worker_id);

-- ============================================================
-- IDEMPOTENCY / PROCESSED WORK — Prevents duplicate side-effects
-- ============================================================
CREATE TABLE processed_work (
    work_id      TEXT NOT NULL REFERENCES work_items(id),
    worker_id    TEXT NOT NULL,
    outcome_hash TEXT NOT NULL,      -- hash of (work_id, result_signature)
    result_json  TEXT NOT NULL,      -- cached result for returning to deduped callers
    created_at   INTEGER NOT NULL DEFAULT (strftime('%s','now')*1000),
    PRIMARY KEY (work_id, worker_id, outcome_hash)
);
CREATE UNIQUE INDEX idx_processed_work ON processed_work(work_id);

-- ============================================================
-- RELEASES — Simple release manager with rollback
-- ============================================================
CREATE TABLE releases (
    id              TEXT PRIMARY KEY,               -- UUID
    version         TEXT NOT NULL UNIQUE,           -- e.g., "v1", "v2"
    created_at      INTEGER NOT NULL DEFAULT (strftime('%s','now')*1000),
    deployed_at     INTEGER,
    status          TEXT NOT NULL DEFAULT 'DRAFT'
                    CHECK (status IN (
                        'DRAFT','DEPLOYING','ACTIVE',
                        'ROLLED_BACK','FAILED','BAD'
                    )),
    previous_version TEXT REFERENCES releases(version),
    rollback_target  TEXT REFERENCES releases(version),
    is_active        INTEGER NOT NULL DEFAULT 0,    -- 0/1 (enforce 1 via trigger)
    reason           TEXT,
    config_json      TEXT                           -- simulated release payload
);
CREATE UNIQUE INDEX idx_single_active_release ON releases(is_active) WHERE is_active = 1;

-- ============================================================
-- EVENTS / AUDIT LOG — Central append-only log
-- ============================================================
CREATE TABLE events (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,  -- monotonic
    timestamp   INTEGER NOT NULL DEFAULT (strftime('%s','now')*1000),
    event_type  TEXT NOT NULL,                      -- see enum below
    entity_type TEXT NOT NULL,                      -- WORK|WORKER|RELEASE|SYSTEM|DEPENDENCY|INJECTION
    entity_id   TEXT NOT NULL,
    severity    TEXT NOT NULL DEFAULT 'INFO'
                CHECK (severity IN ('DEBUG','INFO','WARN','ERROR','CRITICAL')),
    reason      TEXT,                               -- WHY did this happen?
    details     TEXT,                               -- JSON: WHAT action NEXUS took
    worker_id   TEXT,                               -- if worker-related
    release_id  TEXT                                -- if release-related
);
CREATE INDEX idx_events_time       ON events(timestamp DESC);
CREATE INDEX idx_events_type       ON events(event_type);
CREATE INDEX idx_events_entity     ON events(entity_type, entity_id);
CREATE INDEX idx_events_severity   ON events(severity);
```

### 3.2 Supporting Tables

```sql
-- ============================================================
-- CACHE ENTRIES — With age + freshness tracking (R-08, R-09)
-- ============================================================
CREATE TABLE cache_entries (
    cache_key       TEXT PRIMARY KEY,    -- e.g., "inventory:SKU-100"
    source_of_truth TEXT NOT NULL,       -- "DB" or "CACHE" (who owns truth when disagree)
    value           TEXT NOT NULL,       -- JSON
    db_value        TEXT,                -- last known DB value (for disagreement check)
    created_at      INTEGER NOT NULL DEFAULT (strftime('%s','now')*1000),
    updated_at      INTEGER NOT NULL DEFAULT (strftime('%s','now')*1000),
    stale_after_sec INTEGER NOT NULL DEFAULT 30
);

-- ============================================================
-- FAILURE INJECTIONS — Active injections (R-15)
-- ============================================================
CREATE TABLE failure_injections (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    type          TEXT NOT NULL,       -- WORKER_CRASH|WORKER_KILL|WORKER_SLOW|
                                      -- DUPLICATE_WORK|DEPENDENCY_BREAK|BAD_RELEASE
    target        TEXT NOT NULL,       -- worker_id | dependency_name | release_id
    params        TEXT,                -- JSON config (e.g., slow_ms, duplicate_count)
    is_active     INTEGER NOT NULL DEFAULT 1,
    injected_at   INTEGER NOT NULL DEFAULT (strftime('%s','now')*1000),
    resolved_at   INTEGER,
    injected_by   TEXT NOT NULL DEFAULT 'operator'
);

-- ============================================================
-- METRICS SNAPSHOTS — 1-min buckets for trend lines
-- ============================================================
CREATE TABLE metrics_snapshots (
    bucket_start       INTEGER PRIMARY KEY,  -- epoch ms, floor to minute
    jobs_accepted      INTEGER NOT NULL DEFAULT 0,
    jobs_completed     INTEGER NOT NULL DEFAULT 0,
    jobs_failed        INTEGER NOT NULL DEFAULT 0,
    retries_scheduled  INTEGER NOT NULL DEFAULT 0,
    jobs_dead          INTEGER NOT NULL DEFAULT 0,
    queue_depth        INTEGER NOT NULL DEFAULT 0,
    backlog_age_max_ms INTEGER NOT NULL DEFAULT 0,
    worker_failures    INTEGER NOT NULL DEFAULT 0
);
```

### 3.3 Event Types (R-05)

```
WORK_ACCEPTED, WORK_ASSIGNED, WORK_STARTED, WORK_COMPLETED,
WORK_FAILED, RETRY_SCHEDULED, WORK_DEAD, WORK_DUPLICATE_DETECTED,
WORKER_STARTED, WORKER_READY, WORKER_BUSY, WORKER_DEGRADED,
WORKER_FAILED, WORKER_RESTARTED, WORKER_QUARANTINED, WORKER_STOPPED,
WORKER_HEARTBEAT,
RELEASE_CREATED, RELEASE_DEPLOYED, RELEASE_ROLLED_BACK,
ROLLBACK_STARTED, ROLLBACK_COMPLETED, RELEASE_FAILED,
FAILURE_INJECTED, FAILURE_RESOLVED,
DEPENDENCY_BROKEN, DEPENDENCY_RESTORED,
DATA_DISAGREEMENT, CACHE_STALE,
INCIDENT_DETECTED, INCIDENT_RESOLVED,
RECOVERY_STARTED, RECOVERY_STOPPED, BACKLOG_GROWTH_ALERT,
SYSTEM_STARTED, SYSTEM_RECOVERED
```

---

## 4. STATE MACHINES

### 4.1 Work Item State Machine (R-02)

```
                 ┌──────────┐
                 │ PENDING  │ ◀── Retry scheduled (new scheduled_at)
                 └────┬─────┘
                      │ assign (scheduler picks)
                      ▼
                 ┌──────────────┐
           ┌────▶│  PROCESSING  │
           │     └──┬───────┬───┘
           │   succ │       │ fail
           │        ▼       ▼
           │  ┌──────────┐ ┌───────────┐  attempts < max
           │  │COMPLETED │ │ RETRYING  │───────────────┐
           │  └──────────┘ └───────────┘               │
           │                              attempts >= max│
           │        retry_delay elapsed                ▼
           └───────────────────────────────       ┌────────┐
                                                   │  DEAD  │
                                                   └────────┘
```

**Valid Transitions (enforced):**
| From | To | Trigger |
|------|-----|---------|
| PENDING | PROCESSING | Scheduler assigns to READY worker |
| PROCESSING | COMPLETED | Worker reports success |
| PROCESSING | RETRYING | Worker reports failure OR timeout/crash, attempts < max |
| RETRYING | PROCESSING | scheduled_at reached, re-assigned |
| PROCESSING | DEAD | Worker reports failure, attempts >= max |
| RETRYING | DEAD | (Direct) Manual quarantine or max-retries at schedule time |

**Invalid transitions → rejected with 409 + audit event.**

### 4.2 Worker State Machine

```
STARTING ──ready──▶ READY ──assign──▶ BUSY ──success──▶ READY
   │                   │                  │
   │ start             │ 5 consec fails   │ fail
   ▼                   ▼                  ▼
 STOPPED            DEGRADED          RETRYING┐
                      │    │               │  │
                      │    │ 3 successes   │  │
                      │    └───────┐       │  │max retries
                      ▼            │       ▼  ▼
                QUARANTINED◀───────┘     FAILED
```

---

## 5. API DESIGN (REST)

### 5.1 Health & Observability
```
GET  /api/health
    → { liveness: OK, readiness: OK/DEGRADED, behavioral_health: {...},
        degraded_dependencies: [...], stale_services: [...] }

GET  /api/metrics
    → { queue_depths, throughputs, retry_rate, backlog_age,
        active_release, suspected_release, incidents }

GET  /api/incidents
    → List of active/historical incidents with:
      { id, title, started_at, suspected_release, affected_count, nexus_action, investigate_first }
```

### 5.2 Work
```
POST /api/work
    BODY: { idempotency_key?, type, payload }
    → 202 ACCEPTED  { id, status: "PENDING", idempotency_key }
    → 409 DEDUPED   { id, status, duplicated: true, existing_result }

GET  /api/work
    ?status=PENDING&release=v2&limit=100&offset=0
    → [ {id,type,status,attempts,assigned_to,created_at,scheduled_at,...} ]

GET  /api/work/:id
    → work item + attempts + events

POST /api/work/:id/complete   (worker callback)
    BODY: { worker_id, result, duration_ms }
    → 200 { status: "COMPLETED", idempotent_replay: false|true }

POST /api/work/:id/fail       (worker callback)
    BODY: { worker_id, error, duration_ms, outcome: "FAILURE"|"CRASH"|"TIMEOUT" }
    → 200 { next_status: "RETRYING"|"DEAD", scheduled_at?, reason }
```

### 5.3 Workers
```
GET    /api/workers
GET    /api/workers/:id
GET    /api/workers/:id/belief      (R-14)
POST   /api/workers/:id/restart
POST   /api/workers/:id/stop
POST   /api/workers/:id/quarantine
POST   /api/workers/:id/heartbeat   (internal)
```

### 5.4 Releases
```
POST   /api/releases
    BODY: { version, config_json?, reason }
GET    /api/releases
GET    /api/releases/:id
POST   /api/releases/:id/deploy
    → 200 { previous_active, new_active, rollback_target }
POST   /api/releases/:id/rollback
    → 200 { from: "v2", to: "v1", status: "ROLLED_BACK", actions: [...] }
    → 409 { error: "No rollback target configured" }
```

### 5.5 Audit / Timeline
```
GET  /api/events
    ?event_type=WORK_FAILED&severity=ERROR&entity_type=WORKER&since=...&limit=200
    → [ {id,timestamp,event_type,entity_type,entity_id,severity,reason,details,...} ]

GET  /api/timeline
    → Chronological merged view (releases + work events + worker events + incidents)
```

### 5.6 Cache / Disagreement (R-08, R-09)
```
GET  /api/cache/:key
    → { cache_key, value, age_seconds, status: "FRESH"|"STALE",
        db_value, disagreement: true|false, source_of_truth }

GET  /api/cache
    → Summary: entries count, stale_count, disagreement_count
```

### 5.7 Failure Injection (R-15)
```
POST   /api/failures/worker/:id/crash        → simulate crash on next work
POST   /api/failures/worker/:id/kill         → stop worker + QUARANTINE
POST   /api/failures/worker/:id/slow         → BODY { delay_ms: 2000 }
POST   /api/failures/duplicate               → BODY { work_id, count: 2 }
POST   /api/failures/dependency              → BODY { name: "inventory-svc" }
POST   /api/failures/release                 → BODY { version: "v2-bad", mark_bad: true }
GET    /api/failures                         → list active injections
DELETE /api/failures/:id                     → resolve injection
```

---

## 6. FAILURE SCENARIOS (HANDLED)

| Scenario | Detection | Response | Persisted? |
|----------|-----------|----------|------------|
| Backend crash with pending work | On boot: scan PROCESSING/PENDING/RETRYING | Mark in-flight as RETRYING (with next-schedule); resume | ✅ attempt counters preserved |
| Worker crashes mid-job | Worker heartbeat timeout (10s) | Re-assign; increment attempt; check dedup on new worker | ✅ CRASH outcome in attempts |
| Worker crashes before ack | Same as above + processed_work check | New worker → lookup processed_work; if exists → return cached result | ✅ |
| Retry exhaustion | attempts >= max_attempts | Move to DEAD; audit WORK_DEAD; incident if count spikes | ✅ DEAD state |
| Duplicate submission | idempotency_key UNIQUE | Return existing work item; log WORK_DUPLICATE_DETECTED | ✅ dedup recorded |
| Bad release causes failures | Post-deploy failure rate > 2x baseline | Create incident; tag suspected release; operator can rollback | ✅ event correlation |
| Slow worker → backlog | Queue growth rate + latency p95 | Recovery token bucket; alert; operator dashboard | ✅ metrics snapshots |
| Cache stale / disagree | stale_after_sec + value compare | Show STALE label; DATA_DISAGREEMENT event; UI banner | ✅ cache_entry timestamps |
| Worker consecutive failures | consecutive_failures counter | DEGRADED at 3; QUARANTINE at 5 | ✅ worker row + events |

---

## 7. IMPLEMENTATION ORDER (HANDBOOK COMPLIANT)

### Phase 1–2: Foundation (Quick)
1. Create `/nexus/backend` with package.json (Express, better-sqlite3, cors, dotenv, uuid)
2. Module skeleton: config/, db/, models/, repositories/, services/, workers/,
   controllers/, routes/, middleware/, utils/, events/, failure-injection/
3. `db/index.js` → SQLite init, WAL mode, FK enabled, PRAGMA synchronous=FULL

### Phase 3: Schema & Repositories
4. Run CREATE TABLE DDL + indexes + triggers (single active release etc.)
5. Repository layer: WorkRepo, WorkerRepo, AttemptRepo, ProcessedWorkRepo,
   ReleaseRepo, EventRepo, CacheRepo, InjectionRepo, MetricsRepo

### Phase 4: Work Lifecycle (State Machine)
6. `services/WorkService.js`:
   - `acceptWork()` → BEGIN; INSERT work; INSERT event WORK_ACCEPTED; COMMIT; return 202
   - State transition validator (throw if invalid)
   - `completeWork()` → dedup check → update work + attempts + event
   - `failWork()` → attempt counter, decide RETRYING vs DEAD, compute backoff, schedule
7. Routes + controllers for work endpoints

### Phase 5: Worker Simulation
8. `workers/WorkerRuntime.js`:
   - Spawn N simulated workers (default 3) as in-memory async loops
   - Each worker: poll for READY → claim work → simulate processing (with injection hooks) → callback complete/fail
   - Heartbeat every 2s (write to DB)
   - Consecutive failure tracking → DEGRADED/QUARANTINE
   - Slow mode → artificial delay
   - Crash mode → throw before ack

### Phase 6: Retry System
9. `services/RetryScheduler.js` (background interval):
   - Every 500ms: SELECT work WHERE status IN ('PENDING','RETRYING') AND (scheduled_at IS NULL OR scheduled_at <= now) LIMIT batch_size
   - Assign to READY workers with concurrency limit
   - Exponential backoff: `delay = base * 2^(attempts-1)` capped at 60s; jitter ±20%
   - Persist scheduled_at BEFORE returning

### Phase 7: Idempotency
10. `services/IdempotencyService.js`:
    - On acceptWork: check idempotency_key UNIQUE → early return existing
    - On completeWork: INSERT processed_work; second complete → return cached result + mark idempotent_replay=true
    - Duplicate work injection → create work with same payload + duplicate flag; log event

### Phase 8: Backend Restart Recovery
11. `services/RecoveryService.js` → runs on boot:
    - Step A: Find workers with last_heartbeat > 10s → mark FAILED/RESTARTING + event
    - Step B: Find work in PROCESSING → move to RETRYING, scheduled_at = now + jitter
    - Step C: Find work in RETRYING with scheduled_at < now → schedule immediately
    - Step D: Restart worker simulation with persisted successful_jobs/failed_jobs counters
    - Step E: Emit SYSTEM_RECOVERED + RECOVERY_STARTED events
    - Step F: Backlog recovery token bucket (start at rate=10/sec, ramp +10 every 5 min to max=30/sec)

### Phase 9: Audit / Event System
12. `events/AuditLog.js` → central `record(type, entity, severity, reason, details)`:
    - Synchronous INSERT (not deferred)
    - All state transitions → call this
    - Every automatic action includes `reason: "..."`
13. Events endpoint + timeline aggregation

### Phase 10: Release + Rollback
14. `services/ReleaseService.js`:
    - createRelease → DRAFT
    - deployRelease → ensure rollback target exists (previous_active); set new is_active=1 old=0; event RELEASE_DEPLOYED; all NEW work tagged with this version
    - rollbackRelease → swap active back to rollback_target; events ROLLBACK_STARTED/COMPLETED; work-in-progress at old version continues (no forced kill)
    - Prevent overlapping: single deploy at a time via DB lock + active check

### Phase 11: Failure Injection
15. `failure-injection/InjectionService.js`:
    - Hooks into worker runtime: beforeProcess → check crash_mode → throw; beforeProcess → check slow_mode → delay
    - POST endpoints for each injection type; each injection creates failure_injection row + FAILURE_INJECTED event
    - Resolve endpoint to undo

### Phase 12: Metrics & Incident Detection
16. `services/MetricsService.js` → every 60s:
    - INSERT metrics_snapshots bucket
    - Compute: throughputs, retry_rate, queue depth, backlog age
17. `services/IncidentService.js` → every 30s:
    - If recent failure_rate > 2x rolling baseline → INCIDENT_DETECTED event
    - Join with recent releases: if within 10 min of deploy → "Suspected release: v2"
    - Compute dashboard answers: What's wrong, when started, what changed, what affected, NEXUS doing, investigate first

### Phase 13: Backend Tests
18. Automated tests (Jest or tape) covering TEST 1–12

### Phase 14–22: Frontend (Only after backend passes all tests)
19. Next.js + Tailwind; 6 pages (Overview, Work, Workers, Releases, Timeline, Failures)
20. API integration layer; loading/error/empty states; stale-data banners
21. End-to-end scenarios

---

## 8. TESTING STRATEGY

### Automated Tests (Phase 13)
Run against a test SQLite DB (file-based, not in-memory → test durability).

| Test # | Scenario | Assertions |
|--------|----------|------------|
| T-01 | accept → complete | work: PENDING→PROCESSING→COMPLETED; events: ACCEPTED,ASSIGNED,STARTED,COMPLETED |
| T-02 | accept 20 → kill server → restart → verify | All 20 recovered; PROCESSING→RETRYING; completed still COMPLETED |
| T-03 | worker crashes mid → retry → succeed | attempt count 1→2; worker FAILED then restarted; outcome COMPLETED |
| T-04 | worker fails 5x consecutively | attempts=5, status=DEAD; work never rescheduled |
| T-05 | same idempotency_key twice | second call returns existing work; only one processed_work row |
| T-06 | fail 2x → restart → retry again | attempt count preserved at 2 (not reset); next is attempt 3 |
| T-07 | deploy v2 → inject failures → rollback | active: v1→v2→v1; events log DEPLOYED, INCIDENT, ROLLBACK |
| T-08 | slow worker (2s each) | backlog grows linearly; backlog_age increases; UI shows backlog alert |
| T-09 | backlog 100 → worker recovery | drain rate starts at 10/s, ramps to 30/s; no worker overload |
| T-10 | cache value ≠ DB value | DATA_DISAGREEMENT event; endpoint returns disagreement:true |
| T-11 | cache not refreshed 45s | endpoint returns status:STALE, age:45; UI labels it stale |
| T-12 | POST failure injection | FAILURE_INJECTED event; failure_injections row active |

### Manual Operator Test (T-13)
- Simulate incident: deploy bad release + crash worker 2 → 5 min → ask new operator 6 questions.
- Pass if: answers >80% correct within 90 seconds.

---

## 9. KNOWN LIMITATIONS & TRADEOFFS

1. **Single Node Only**: Designed for one machine. No sharding / distributed consensus.
2. **SQLite Concurrency**: Writers serialize; readers can parallelize with WAL. Sufficient for hackathon-scale (≤10k jobs).
3. **Simulated Workers**: JS loops, not OS processes. "Crash" = throw in-loop; not OS-level. (Spec allows local simulation.)
4. **Approximate Timing**: All clocks = local wall-clock. No NTP. Monotonic event-id used for ordering tiebreaks.
5. **Dedup Scope**: Per (work_id, worker_id). Global dedup across workers would need distributed lock manager; out of scope.
6. **Result Replay**: On duplicate complete, returns cached result JSON. If side-effects are non-commutative beyond this boundary, external system must own dedup.
7. **Backlog Recovery Rate**: Static ramp (10→20→30 every 5 min). Not adaptive to CPU/memory load (would require OS stats lib).
8. **No Backups**: SQLite file is durability. Operator expected to copy the DB file manually.

---

## 10. FILES TO BE CREATED

```
nexus/
├── IMPLEMENTATION_PLAN.md    (this file)
├── ACCOUNT.md                (written at end — audit of R-01..R-15)
├── README.md                 (written at end)
└── backend/
    ├── package.json
    ├── .env                  (PORT=4000, DB_PATH=./data/nexus.db, etc.)
    ├── .gitignore
    ├── data/                 (SQLite DB lives here, gitignored)
    ├── src/
    │   ├── app.js            (Express assembly)
    │   ├── server.js         (listen + boot recovery)
    │   ├── config/
    │   │   └── index.js      (retries, backoff, rates, etc.)
    │   ├── db/
    │   │   ├── index.js      (better-sqlite3 init + PRAGMAs)
    │   │   └── schema.js     (DDL + indexes)
    │   ├── repositories/
    │   │   ├── WorkRepo.js
    │   │   ├── WorkerRepo.js
    │   │   ├── AttemptRepo.js
    │   │   ├── ProcessedWorkRepo.js
    │   │   ├── ReleaseRepo.js
    │   │   ├── EventRepo.js
    │   │   ├── CacheRepo.js
    │   │   ├── InjectionRepo.js
    │   │   └── MetricsRepo.js
    │   ├── services/
    │   │   ├── WorkService.js
    │   │   ├── RetryScheduler.js
    │   │   ├── IdempotencyService.js
    │   │   ├── RecoveryService.js
    │   │   ├── ReleaseService.js
    │   │   ├── MetricsService.js
    │   │   ├── IncidentService.js
    │   │   └── CacheService.js
    │   ├── workers/
    │   │   └── WorkerRuntime.js
    │   ├── failure-injection/
    │   │   └── InjectionService.js
    │   ├── events/
    │   │   └── AuditLog.js
    │   ├── controllers/
    │   │   ├── health.js
    │   │   ├── work.js
    │   │   ├── workers.js
    │   │   ├── releases.js
    │   │   ├── events.js
    │   │   ├── incidents.js
    │   │   ├── cache.js
    │   │   ├── metrics.js
    │   │   └── failures.js
    │   ├── routes/
    │   │   └── index.js      (mounts all controllers)
    │   ├── middleware/
    │   │   ├── validate.js
    │   │   └── errorHandler.js
    │   └── utils/
    │       ├── time.js
    │       ├── ids.js
    │       ├── state.js      (transition tables)
    │       └── crypto.js
    └── tests/
        ├── t01_accept_complete.test.js
        ├── t02_crash_recovery.test.js
        ├── ... through t12_failure_injection.test.js
        └── helpers/
            └── testHarness.js
```

---

*End of IMPLEMENTATION_PLAN.md. Proceeding to PHASE 1–2 (Backend Scaffold) upon operator review.*
