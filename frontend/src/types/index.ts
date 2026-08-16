export type WorkStatus = 'PENDING' | 'PROCESSING' | 'RETRYING' | 'COMPLETED' | 'DEAD';

export type WorkerStatus =
  | 'STARTING'
  | 'READY'
  | 'BUSY'
  | 'DEGRADED'
  | 'FAILED'
  | 'QUARANTINED'
  | 'STOPPED';

export type ReleaseStatus = 'DRAFT' | 'DEPLOYING' | 'ACTIVE' | 'ROLLED_BACK' | 'FAILED' | 'BAD';

export type Severity = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR' | 'CRITICAL';

export interface ApiResponse<T = unknown> {
  ok: boolean;
  error?: string;
  data?: T;
  [key: string]: unknown;
}

export interface WorkItem {
  id: string;
  idempotency_key: string;
  type: string;
  payload: string | unknown;
  status: WorkStatus;
  attempts: number;
  max_attempts: number;
  assigned_to: string | null;
  processed_by: string | null;
  worker_id?: string | null;
  outcome?: string | null;
  last_error?: string | null;
  error?: string | null;
  scheduled_at: number | null;
  next_retry_at?: number | null;
  release_version: string | null;
  created_at: number;
  updated_at: number;
  completed_at?: number | null;
}

export interface WorkerBelief {
  healthy: boolean;
  reason: string | null;
  age_ms: number | null;
  updated_at: number;
  belief_age_sec: number | null;
  what_would_change_this_belief: string | null;
}

export interface Worker {
  id: string;
  status: WorkerStatus;
  current_work_id: string | null;
  successful_jobs: number;
  failed_jobs: number;
  consecutive_failures: number;
  restart_count: number;
  last_heartbeat: number | null;
  last_heartbeat_at?: number | null;
  last_success_at: number | null;
  health_reason: string | null;
  slow_mode: number;
  slow_delay_ms: number;
  crash_mode: number;
  created_at: number;
  updated_at: number;
  belief?: WorkerBelief;
}

export interface WorkerCounts {
  STARTING: number;
  READY: number;
  BUSY: number;
  DEGRADED: number;
  FAILED: number;
  QUARANTINED: number;
  STOPPED: number;
}

export interface Release {
  id: string;
  version: string;
  status: ReleaseStatus;
  created_at: number;
  deployed_at: number | null;
  rolled_back_at?: number | null;
  previous_version: string | null;
  rollback_target: string | null;
  is_active: number;
  reason: string | null;
  config_json: string | unknown | null;
  marked_bad_at?: number | null;
  updated_at: number;
}

export interface Incident {
  id: string;
  title: string;
  started_at: number;
  ended_at: number | null;
  status: 'ACTIVE' | 'RESOLVED';
  suspected_release: string | null;
  affected_count: number;
  nexus_action: string | null;
  investigate_first: string | null;
  details: string | unknown | null;
  created_at: number;
}

export interface AuditEvent {
  id: number;
  timestamp: number;
  event_type: string;
  entity_type: string;
  entity_id: string;
  severity: Severity;
  reason: string | null;
  details: string | unknown | null;
  worker_id: string | null;
  release_id: string | null;
  release_version?: string | null;
}

export interface DependencyStatus {
  name: string;
  available: boolean;
  status: string;
  kind?: string;
}

export interface WorkCounts {
  PENDING: number;
  PROCESSING: number;
  RETRYING: number;
  COMPLETED: number;
  DEAD: number;
}

export interface QueueInfo {
  depth: number;
  oldest_pending_created_at: number | null;
  oldest_pending_age_ms: number;
}

export interface RatesInfo {
  accepted_per_sec: number;
  completed_per_sec: number;
  failed_per_sec: number;
  retry_rate_per_sec: number;
  window_buckets: number;
}

export interface RecoveryInfo {
  active: boolean;
  current_rate_per_sec: number;
  max_rate_per_sec: number;
  tokens: number;
}

export interface MetricsBucket {
  bucket_start: number;
  jobs_accepted: number;
  jobs_completed: number;
  jobs_failed: number;
  retries_scheduled: number;
  jobs_dead: number;
  queue_depth: number;
  backlog_age_max_ms: number;
  worker_failures: number;
}

export interface ActiveReleaseSummary {
  id: string;
  version: string;
  deployed_at: number | null;
}

export interface MetricsData {
  work: WorkCounts;
  workers: WorkerCounts;
  active_release: ActiveReleaseSummary | null;
  queue: QueueInfo;
  rates: RatesInfo;
  recovery: RecoveryInfo | null;
  recent_buckets: MetricsBucket[];
}

export interface HealthResponse {
  liveness: string;
  readiness: string;
  behavioral_health: string;
  uptime_ms: number;
  dependencies: DependencyStatus[];
  degraded_dependencies: string[];
  stale_services: string[];
  work_counts: WorkCounts;
  queue: QueueInfo;
  rates: RatesInfo;
  active_incidents: number;
}

export interface MetricsResponse {
  ok: boolean;
  metrics: MetricsData;
}

export interface CacheItem {
  cache_key: string;
  value?: unknown;
  db_value?: unknown | null;
  source_of_truth?: string;
  age_seconds: number;
  stale_after_sec: number;
  status: 'STALE' | 'FRESH';
  disagreement: boolean;
  updated_at?: number;
}

export interface CacheSummary {
  total: number;
  stale: number;
  disagreement: number;
}

export interface Injection {
  id: number;
  type: string;
  target: string;
  params: string | unknown | null;
  is_active: number;
  injected_at: number;
  resolved_at: number | null;
  injected_by: string;
}

export interface InjectionListResponse {
  active: Injection[];
  recent: Injection[];
  broken_dependencies: string[];
}

export interface IncidentsListResponse {
  active: Incident[];
  all: Incident[];
}

export interface WorkSummary {
  total: number;
  by_status: WorkCounts;
  backlog_depth: number;
  dead_count: number;
  processing_count: number;
}

export interface WorkListResponse {
  ok: boolean;
  count: number;
  summary: WorkSummary;
  items: WorkItem[];
}

export interface WorkAcceptResponse {
  ok: boolean;
  duplicated: boolean;
  idempotent_replay: boolean;
  id: string;
  idempotency_key: string;
  status: WorkStatus;
  work: WorkItem;
}

export interface WorkGetResponse {
  ok: boolean;
  item: WorkItem;
  attempts?: unknown[];
  processed_work?: unknown | null;
}

export interface WorkerListResponse {
  ok: boolean;
  items: Worker[];
  counts: WorkerCounts;
}

export interface WorkerGetResponse {
  ok: boolean;
  worker: Worker;
}

export interface WorkerBeliefResponse {
  ok: boolean;
  id: string;
  belief: WorkerBelief;
}

export interface ReleasesListResponse {
  ok: boolean;
  active: Release | null;
  items: Release[];
}

export interface ReleaseGetResponse {
  ok: boolean;
  release: Release;
}

export interface EventsListResponse {
  ok: boolean;
  count: number;
  events: AuditEvent[];
}

export interface CacheListResponse {
  ok: boolean;
  summary: CacheSummary;
  items: CacheItem[];
}

export interface CacheGetResponse {
  ok: boolean;
  cache: CacheItem;
}

export interface WorkCompleteResponse {
  ok: boolean;
  status: WorkStatus;
  already_completed: boolean;
  idempotent_replay: boolean;
  cached_result?: unknown;
}

export interface WorkFailResponse {
  ok: boolean;
  work?: WorkItem | null;
  will_retry?: boolean;
  next_retry_at?: number | null;
  dead_lettered?: boolean;
  [key: string]: unknown;
}

export interface ReleaseCreateResponse {
  ok: boolean;
  release: Release;
}

export interface ReleaseDeployResponse {
  ok: boolean;
  release: Release;
  previous_active: Release | null;
  rollback_target: string | null;
}

export interface ReleaseRollbackResponse {
  ok: boolean;
  from: string;
  to: string;
  release: Release;
}

export interface CacheSetBody {
  cache_key?: string;
  value: unknown;
  db_value?: unknown;
  source_of_truth?: string;
  stale_after_sec?: number;
}

export interface WorkAcceptBody {
  idempotency_key?: string;
  type: string;
  payload: unknown;
  max_attempts?: number;
}

export interface WorkCompleteBody {
  worker_id: string;
  result?: unknown;
  duration_ms?: number;
}

export interface WorkFailBody {
  worker_id: string;
  error: string;
  outcome?: string;
  duration_ms?: number;
}

export interface WorkerQuarantineBody {
  reason?: string;
}

export interface ReleaseCreateBody {
  version: string;
  reason?: string;
  config_json?: unknown;
}

export interface ReleaseRollbackBody {
  reason?: string;
}

export interface ReleaseMarkBadBody {
  reason?: string;
}

export interface WorkerSlowBody {
  delay_ms?: number;
}

export interface DuplicateWorkBody {
  work_id: string;
  count?: number;
}

export interface BreakDependencyBody {
  name?: string;
}

export interface BadReleaseBody {
  version?: string;
  reason?: string;
}

export interface WorkListParams {
  status?: WorkStatus;
  release?: string;
  worker?: string;
  limit?: number;
  offset?: number;
}

export interface EventsListParams {
  limit?: number;
  offset?: number;
  since?: number;
  until?: number;
  event_type?: string;
  entity_type?: string;
  entity_id?: string;
  severity?: Severity;
  release_id?: string;
}

export interface TimelineParams {
  limit?: number;
  since?: number;
}
