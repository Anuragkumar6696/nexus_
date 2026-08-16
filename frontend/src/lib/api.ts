import type {
  HealthResponse,
  MetricsResponse,
  IncidentsListResponse,
  WorkAcceptResponse,
  WorkListResponse,
  WorkGetResponse,
  WorkCompleteResponse,
  WorkFailResponse,
  WorkSummary,
  WorkerListResponse,
  WorkerGetResponse,
  WorkerBeliefResponse,
  ReleasesListResponse,
  ReleaseGetResponse,
  ReleaseCreateResponse,
  ReleaseDeployResponse,
  ReleaseRollbackResponse,
  EventsListResponse,
  CacheListResponse,
  CacheGetResponse,
  InjectionListResponse,
  WorkAcceptBody,
  WorkCompleteBody,
  WorkFailBody,
  WorkerQuarantineBody,
  ReleaseCreateBody,
  ReleaseRollbackBody,
  ReleaseMarkBadBody,
  WorkerSlowBody,
  DuplicateWorkBody,
  BreakDependencyBody,
  BadReleaseBody,
  WorkListParams,
  EventsListParams,
  TimelineParams,
  CacheSetBody,
  Release,
  Worker,
} from '../types';

const BASE_URL =
  (typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_API_URL) ||
  'http://localhost:4000';

async function request<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const url = `${BASE_URL}${endpoint}`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };

  const config: RequestInit = {
    ...options,
    headers,
  };

  try {
    const res = await fetch(url, config);
    let data: unknown;
    try {
      data = await res.json();
    } catch {
      data = await res.text();
    }

    if (!res.ok) {
      if (res.status === 409) {
        return data as T;
      }
      const errorMsg =
        (typeof data === 'object' && data !== null && 'error' in data
          ? (data as { error?: string }).error
          : undefined) ||
        (typeof data === 'object' && data !== null && 'message' in data
          ? (data as { message?: string }).message
          : undefined) ||
        `Request failed with status ${res.status}: ${res.statusText}`;
      throw new Error(errorMsg);
    }

    return data as T;
  } catch (err) {
    if (err instanceof Error) {
      throw err;
    }
    throw new Error(
      err instanceof Object && 'message' in err
        ? String((err as { message?: unknown }).message)
        : 'Unknown network error'
    );
  }
}

export const api = {
  health: {
    get: (): Promise<HealthResponse> => request<HealthResponse>('/health'),
  },

  metrics: {
    get: (): Promise<MetricsResponse> => request<MetricsResponse>('/metrics'),
  },

  incidents: {
    list: (): Promise<IncidentsListResponse> =>
      request<IncidentsListResponse>('/incidents'),
    resolve: (id: string): Promise<{ ok: boolean }> =>
      request<{ ok: boolean }>(`/incidents/${id}/resolve`, { method: 'POST' }),
  },

  work: {
    accept: (body: WorkAcceptBody): Promise<WorkAcceptResponse> =>
      request<WorkAcceptResponse>('/work', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    summary: (): Promise<{ ok: boolean; summary: WorkSummary }> =>
      request<{ ok: boolean; summary: WorkSummary }>('/work/summary'),
    list: (params?: WorkListParams): Promise<WorkListResponse> => {
      const qs = new URLSearchParams();
      if (params) {
        if (params.status) qs.set('status', params.status);
        if (params.release) qs.set('release', params.release);
        if (params.worker) qs.set('worker', params.worker);
        if (params.limit !== undefined) qs.set('limit', String(params.limit));
        if (params.offset !== undefined) qs.set('offset', String(params.offset));
      }
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return request<WorkListResponse>(`/work${suffix}`);
    },
    get: (id: string): Promise<WorkGetResponse> =>
      request<WorkGetResponse>(`/work/${id}`),
    complete: (
      id: string,
      body: WorkCompleteBody
    ): Promise<WorkCompleteResponse> =>
      request<WorkCompleteResponse>(`/work/${id}/complete`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    fail: (id: string, body: WorkFailBody): Promise<WorkFailResponse> =>
      request<WorkFailResponse>(`/work/${id}/fail`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
  },

  workers: {
    list: (): Promise<WorkerListResponse> =>
      request<WorkerListResponse>('/workers'),
    get: (id: string): Promise<WorkerGetResponse> =>
      request<WorkerGetResponse>(`/workers/${id}`),
    belief: (id: string): Promise<WorkerBeliefResponse> =>
      request<WorkerBeliefResponse>(`/workers/${id}/belief`),
    restart: (id: string): Promise<{ ok: boolean; worker: Worker }> =>
      request<{ ok: boolean; worker: Worker }>(`/workers/${id}/restart`, {
        method: 'POST',
      }),
    stop: (id: string): Promise<{ ok: boolean; worker: Worker }> =>
      request<{ ok: boolean; worker: Worker }>(`/workers/${id}/stop`, {
        method: 'POST',
      }),
    quarantine: (
      id: string,
      body?: WorkerQuarantineBody
    ): Promise<{ ok: boolean; worker: Worker }> =>
      request<{ ok: boolean; worker: Worker }>(`/workers/${id}/quarantine`, {
        method: 'POST',
        body: JSON.stringify(body || {}),
      }),
    heartbeat: (id: string): Promise<{ ok: boolean }> =>
      request<{ ok: boolean }>(`/workers/${id}/heartbeat`, { method: 'POST' }),
  },

  releases: {
    create: (body: ReleaseCreateBody): Promise<ReleaseCreateResponse> =>
      request<ReleaseCreateResponse>('/releases', {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    list: (): Promise<ReleasesListResponse> =>
      request<ReleasesListResponse>('/releases'),
    get: (id: string): Promise<ReleaseGetResponse> =>
      request<ReleaseGetResponse>(`/releases/${id}`),
    deploy: (id: string): Promise<ReleaseDeployResponse> =>
      request<ReleaseDeployResponse>(`/releases/${id}/deploy`, {
        method: 'POST',
      }),
    rollback: (
      id: string,
      body?: ReleaseRollbackBody
    ): Promise<ReleaseRollbackResponse> =>
      request<ReleaseRollbackResponse>(`/releases/${id}/rollback`, {
        method: 'POST',
        body: JSON.stringify(body || {}),
      }),
    markBad: (
      id: string,
      body?: ReleaseMarkBadBody
    ): Promise<{ ok: boolean; release: Release }> =>
      request<{ ok: boolean; release: Release }>(`/releases/${id}/mark-bad`, {
        method: 'POST',
        body: JSON.stringify(body || {}),
      }),
  },

  events: {
    list: (params?: EventsListParams): Promise<EventsListResponse> => {
      const qs = new URLSearchParams();
      if (params) {
        if (params.limit !== undefined) qs.set('limit', String(params.limit));
        if (params.offset !== undefined) qs.set('offset', String(params.offset));
        if (params.since !== undefined) qs.set('since', String(params.since));
        if (params.until !== undefined) qs.set('until', String(params.until));
        if (params.event_type) qs.set('event_type', params.event_type);
        if (params.entity_type) qs.set('entity_type', params.entity_type);
        if (params.entity_id) qs.set('entity_id', params.entity_id);
        if (params.severity) qs.set('severity', params.severity);
        if (params.release_id) qs.set('release_id', params.release_id);
      }
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return request<EventsListResponse>(`/events${suffix}`);
    },
    timeline: (params?: TimelineParams): Promise<EventsListResponse> => {
      const qs = new URLSearchParams();
      if (params) {
        if (params.limit !== undefined) qs.set('limit', String(params.limit));
        if (params.since !== undefined) qs.set('since', String(params.since));
      }
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      return request<EventsListResponse>(`/timeline${suffix}`);
    },
  },

  cache: {
    list: (): Promise<CacheListResponse> => request<CacheListResponse>('/cache'),
    get: (key: string): Promise<CacheGetResponse> =>
      request<CacheGetResponse>(`/cache/${encodeURIComponent(key)}`),
    set: (key: string, body: CacheSetBody): Promise<CacheGetResponse> => {
      const payload = { cache_key: key, ...body };
      return request<CacheGetResponse>('/cache', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    seedExample: (): Promise<{ ok: boolean; seeded: unknown[] }> =>
      request<{ ok: boolean; seeded: unknown[] }>('/cache/seed'),
  },

  failures: {
    list: (): Promise<InjectionListResponse> =>
      request<InjectionListResponse>('/failures'),
    crashWorker: (
      id: string
    ): Promise<{ ok: boolean; id: number; message: string; [k: string]: unknown }> =>
      request<{ ok: boolean; id: number; message: string; [k: string]: unknown }>(
        `/failures/worker/${id}/crash`,
        { method: 'POST' }
      ),
    killWorker: (
      id: string
    ): Promise<{ ok: boolean; id: number; message: string; [k: string]: unknown }> =>
      request<{ ok: boolean; id: number; message: string; [k: string]: unknown }>(
        `/failures/worker/${id}/kill`,
        { method: 'POST' }
      ),
    slowWorker: (
      id: string,
      body?: WorkerSlowBody
    ): Promise<{ ok: boolean; id: number; message: string; [k: string]: unknown }> =>
      request<{ ok: boolean; id: number; message: string; [k: string]: unknown }>(
        `/failures/worker/${id}/slow`,
        { method: 'POST', body: JSON.stringify(body || {}) }
      ),
    duplicateWork: (
      body: DuplicateWorkBody
    ): Promise<{ ok: boolean; id: number; message: string; [k: string]: unknown }> =>
      request<{ ok: boolean; id: number; message: string; [k: string]: unknown }>(
        '/failures/duplicate',
        { method: 'POST', body: JSON.stringify(body) }
      ),
    breakDependency: (
      body?: BreakDependencyBody
    ): Promise<{ ok: boolean; id: number; message: string; [k: string]: unknown }> =>
      request<{ ok: boolean; id: number; message: string; [k: string]: unknown }>(
        '/failures/dependency',
        { method: 'POST', body: JSON.stringify(body || {}) }
      ),
    badRelease: (
      body?: BadReleaseBody
    ): Promise<{ ok: boolean; id: number; message: string; [k: string]: unknown }> =>
      request<{ ok: boolean; id: number; message: string; [k: string]: unknown }>(
        '/failures/release',
        { method: 'POST', body: JSON.stringify(body || {}) }
      ),
    resolve: (
      id: string | number
    ): Promise<{ ok: boolean; changes?: number }> =>
      request<{ ok: boolean; changes?: number }>(`/failures/${id}`, {
        method: 'DELETE',
      }),
  },
};

export default api;
