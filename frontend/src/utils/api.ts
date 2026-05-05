// ─────────────────────────────────────────────────────────────────────────────
// Constants (safe for both browser and build environments)
// ─────────────────────────────────────────────────────────────────────────────

import type { Agent, Alert, Case, HealthStatus, LogEvent, Task, TaskType, TimelineData } from "../types/type"

// Helper to get URLs only when in browser, with fallback for build/SSR
const getBaseUrls = () => {
  if (typeof window !== 'undefined' && window.location) {
    const PROTOCOL = window.location.protocol === 'https:' ? 'https' : 'http'
    const WS_PROTOCOL = window.location.protocol === 'https:' ? 'wss' : 'ws'
    const HOST = window.location.hostname
    return {
      API_BASE_URL: `${PROTOCOL}://${HOST}:8000/api/v1`,
      HEALTH_URL: `${PROTOCOL}://${HOST}:8000/health`,
      WS_URL: `${WS_PROTOCOL}://${HOST}:8000/ws`,
    }
  }
  // Fallback for Node / build time (will be replaced by actual values at runtime in browser)
  return {
    API_BASE_URL: 'http://localhost:8000/api/v1',
    HEALTH_URL: 'http://localhost:8000/health',
    WS_URL: 'ws://localhost:8000/ws',
  }
}

const urls = getBaseUrls()
export const API_BASE_URL = urls.API_BASE_URL
export const HEALTH_URL = urls.HEALTH_URL
export const WS_URL = urls.WS_URL

// ─────────────────────────────────────────────────────────────────────────────
// Typed error
// ─────────────────────────────────────────────────────────────────────────────

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly detail: string,
    public readonly endpoint: string,
  ) {
    super(`[${status}] ${detail} — ${endpoint}`)
    this.name = 'ApiError'
  }

  get isClientError() { return this.status >= 400 && this.status < 500 }
  get isServerError() { return this.status >= 500 }

  static isNetworkError(err: unknown): err is TypeError {
    return err instanceof TypeError && err.message === 'Failed to fetch'
  }
}

export interface RequestOptions {
  signal?: AbortSignal
  retries?: number
  headers?: Record<string, string>
}

// ── Agents ──────────────────────────────────────────────────────────────────
export interface AgentListParams { status?: 'online' | 'offline' | 'idle' }

// ── Tasks ───────────────────────────────────────────────────────────────────
export interface CreateTaskBody {
  agent_id: string
  task_type: TaskType
  command: string
}
export interface CreateTaskResponse { task_id: string; status: string }

// ── Logs ────────────────────────────────────────────────────────────────────
export interface LogListParams {
  limit?: number; offset?: number; source?: string; hostname?: string; event_id?: string; after?: string
}
export interface LogCountResponse { count: number | string }

// ── Cases ───────────────────────────────────────────────────────────────────
export interface CreateCaseBody { name: string; description?: string }
export interface CreateCaseResponse { case_id: string; name: string }
export interface ReconstructResponse { status: string; events_processed: number }

// ── Rules ───────────────────────────────────────────────────────────────────
export interface RuleReloadResponse { status: string; rules_loaded: number; errors?: string[] }

// ── Alerts ──────────────────────────────────────────────────────────────────
export interface AlertListParams { severity?: 'critical' | 'high' | 'medium' | 'low'; resolved?: boolean; agent_id?: string; limit?: number }
export interface ResolveAlertResponse extends Alert {}

// ─────────────────────────────────────────────────────────────────────────────
// HttpClient
// ─────────────────────────────────────────────────────────────────────────────

type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
interface RawRequestOptions extends RequestOptions {
  method: HttpMethod; path: string; body?: unknown; baseUrl?: string
}
const DEFAULT_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json',
  Accept: 'application/json',
}
async function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}
async function executeRequest<T>(opts: RawRequestOptions): Promise<T> {
  const { method, path, body, signal, headers = {}, retries = 0, baseUrl = API_BASE_URL } = opts
  const url = path.startsWith('http') ? path : `${baseUrl}${path}`
  const init: RequestInit = { method, headers: { ...DEFAULT_HEADERS, ...headers }, signal }
  if (body !== undefined) init.body = JSON.stringify(body)

  let lastError: unknown
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) await sleep(400 * 2 ** (attempt - 1))
    try {
      const response = await fetch(url, init)
      if (!response.ok) {
        let detail = `HTTP ${response.status}`
        try {
          const payload = await response.clone().json() as { detail?: string | { msg: string }[] }
          if (typeof payload.detail === 'string') detail = payload.detail
          else if (Array.isArray(payload.detail)) detail = payload.detail.map(d => d.msg).join(', ')
        } catch { detail = response.statusText || detail }
        const err = new ApiError(response.status, detail, url)
        if (err.isClientError) throw err
        lastError = err
        continue
      }
      if (response.status === 204) return {} as T
      return (await response.json()) as T
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err
      if (err instanceof ApiError && err.isClientError) throw err
      lastError = err
    }
  }
  throw lastError
}

const http = {
  get:    <T>(path: string, opts?: RequestOptions, baseUrl?: string) =>
    executeRequest<T>({ method: 'GET',    path, ...opts, baseUrl }),
  post:   <T>(path: string, body?: unknown, opts?: RequestOptions, baseUrl?: string) =>
    executeRequest<T>({ method: 'POST',   path, body, ...opts, baseUrl }),
  patch:  <T>(path: string, body?: unknown, opts?: RequestOptions) =>
    executeRequest<T>({ method: 'PATCH',  path, body, ...opts }),
  put:    <T>(path: string, body?: unknown, opts?: RequestOptions) =>
    executeRequest<T>({ method: 'PUT',    path, body, ...opts }),
  delete: <T>(path: string, opts?: RequestOptions) =>
    executeRequest<T>({ method: 'DELETE', path, ...opts }),
}

// ─────────────────────────────────────────────────────────────────────────────
// Services
// ─────────────────────────────────────────────────────────────────────────────

class AgentService {
  async list(params?: AgentListParams, opts?: RequestOptions): Promise<Agent[]> {
    const agents = await http.get<Agent[]>('/agents', opts)
    if (params?.status) return agents.filter(a => a.status === params.status)
    return agents
  }
  async get(agentId: string, opts?: RequestOptions): Promise<Agent> {
    return http.get<Agent>(`/agents/${encodeURIComponent(agentId)}`, opts)
  }
  async onlineCount(opts?: RequestOptions): Promise<number> {
    const agents = await this.list(undefined, opts)
    return agents.filter(a => a.status === 'online').length
  }
}

class AlertService {
  async list(params?: AlertListParams, opts?: RequestOptions): Promise<Alert[]> {
    let alerts = await http.get<Alert[]>('/alerts', opts)
    if (params?.severity) alerts = alerts.filter(a => a.severity === params.severity)
    if (params?.resolved !== undefined) alerts = alerts.filter(a => a.resolved === params.resolved)
    if (params?.agent_id) alerts = alerts.filter(a => a.agent_id === params.agent_id)
    if (params?.limit) alerts = alerts.slice(0, params.limit)
    return alerts
  }
  async resolve(alertId: number, opts?: RequestOptions): Promise<ResolveAlertResponse> {
    return http.patch<ResolveAlertResponse>(`/alerts/${alertId}/resolve`, undefined, opts)
  }
  async counts(opts?: RequestOptions) {
    const alerts = await this.list(undefined, opts)
    const critical = alerts.filter(a => a.severity === 'critical').length
    const high     = alerts.filter(a => a.severity === 'high').length
    const medium   = alerts.filter(a => a.severity === 'medium').length
    const low      = alerts.filter(a => a.severity === 'low').length
    return { critical, high, medium, low, total: alerts.length }
  }
  mitreTechniqueCounts(alerts: Alert[], limit = 10) {
    const map: Record<string, number> = {}
    for (const a of alerts) {
      const t = a.mitre_technique || 'Unknown'
      map[t] = (map[t] ?? 0) + 1
    }
    return Object.entries(map).map(([technique, count]) => ({ technique, count })).sort((a, b) => b.count - a.count).slice(0, limit)
  }
}

class TaskService {
  async list(params?: { status?: Task['status']; agent_id?: string; limit?: number }, opts?: RequestOptions): Promise<Task[]> {
    let tasks = await http.get<Task[]>('/tasks', opts)
    if (params?.status) tasks = tasks.filter(t => t.status === params.status)
    if (params?.agent_id) tasks = tasks.filter(t => t.agent_id === params.agent_id)
    if (params?.limit) tasks = tasks.slice(0, params.limit)
    return tasks
  }
  async get(taskId: string, opts?: RequestOptions): Promise<Task> {
    return http.get<Task>(`/tasks/${encodeURIComponent(taskId)}`, opts)
  }
  async create(body: CreateTaskBody, opts?: RequestOptions): Promise<CreateTaskResponse> {
    return http.post<CreateTaskResponse>('/tasks', body, opts)
  }
  collect(agentId: string, hours = 24, opts?: RequestOptions) {
    return this.create({ agent_id: agentId, task_type: 'collect', command: JSON.stringify({ hours }) }, opts)
  }
  query(agentId: string, artifact: string, opts?: RequestOptions) {
    return this.create({ agent_id: agentId, task_type: 'query', command: JSON.stringify({ artifact }) }, opts)
  }
  shell(agentId: string, command: string, opts?: RequestOptions) {
    return this.create({ agent_id: agentId, task_type: 'safe_shell', command }, opts)
  }
  artifact(agentId: string, artifactSpec: Record<string, unknown>, opts?: RequestOptions) {
    return this.create({ agent_id: agentId, task_type: 'artifact', command: JSON.stringify(artifactSpec) }, opts)
  }
  async poll(taskId: string, intervalMs = 2000, timeoutMs = 120000): Promise<Task> {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      const task = await this.get(taskId)
      if (task.status === 'done' || task.status === 'failed') return task
      await sleep(intervalMs)
    }
    throw new Error(`Task ${taskId} did not complete within ${timeoutMs / 1000}s`)
  }
}

class LogService {
  async list(params?: LogListParams, opts?: RequestOptions): Promise<LogEvent[]> {
    const q = new URLSearchParams()
    if (params?.limit)    q.set('limit',    String(params.limit))
    if (params?.offset)   q.set('offset',   String(params.offset))
    if (params?.source)   q.set('source',   params.source)
    if (params?.hostname) q.set('hostname', params.hostname)
    if (params?.event_id) q.set('event_id', params.event_id)
    const qs = q.toString()
    let logs = await http.get<LogEvent[]>(`/logs${qs ? `?${qs}` : ''}`, opts)
    if (params?.after) {
      const afterMs = new Date(params.after).getTime()
      logs = logs.filter(l => new Date(l.timestamp).getTime() > afterMs)
    }
    return logs
  }
  async count(opts?: RequestOptions): Promise<LogCountResponse> {
    return http.get<LogCountResponse>('/logs/count', opts)
  }
  forHost(hostname: string, limit = 50, opts?: RequestOptions) {
    return this.list({ hostname, limit }, opts)
  }
  recent(limit = 100, opts?: RequestOptions) {
    return this.list({ limit }, opts)
  }
}

class CaseService {
  async list(opts?: RequestOptions): Promise<Case[]> {
    return http.get<Case[]>('/cases', opts)
  }
  async get(caseId: string, opts?: RequestOptions): Promise<Case> {
    return http.get<Case>(`/cases/${encodeURIComponent(caseId)}`, opts)
  }
  async create(body: CreateCaseBody, opts?: RequestOptions): Promise<CreateCaseResponse> {
    return http.post<CreateCaseResponse>('/cases', body, opts)
  }
  async reconstruct(caseId: string, hostname?: string, opts?: RequestOptions): Promise<ReconstructResponse> {
    const qs = hostname ? `?hostname=${encodeURIComponent(hostname)}` : ''
    return http.post<ReconstructResponse>(`/timeline/${encodeURIComponent(caseId)}/reconstruct${qs}`, undefined, opts)
  }
  async timeline(caseId: string, hostname?: string, opts?: RequestOptions): Promise<TimelineData> {
    const qs = hostname ? `?hostname=${encodeURIComponent(hostname)}` : ''
    return http.get<TimelineData>(`/timeline/${encodeURIComponent(caseId)}${qs}`, opts)
  }
  async hosts(opts?: RequestOptions): Promise<string[]> {
    return http.get<string[]>('/timeline/hosts', opts)
  }
  async report(caseId: string, hostname?: string, opts?: RequestOptions): Promise<Blob> {
    const { API_BASE_URL: base } = getBaseUrls()
    const qs = hostname ? `?hostname=${encodeURIComponent(hostname)}` : ''
    const url = `${base}/timeline/${encodeURIComponent(caseId)}/report${qs}`
    const response = await fetch(url, { signal: opts?.signal })
    if (!response.ok) {
      const detail = await response.text().catch(() => `HTTP ${response.status}`)
      throw new ApiError(response.status, detail, url)
    }
    return response.blob()
  }
  async getOrCreateTimeline(opts?: RequestOptions): Promise<TimelineData> {
    let cases = await this.list(opts)
    if (!cases.length) {
      const created = await this.create({ name: 'Default Investigation' }, opts)
      cases = [{ id: created.case_id, name: created.name }]
    }
    const caseId = cases[0].id
    await this.reconstruct(caseId, undefined, opts)
    return this.timeline(caseId, undefined, opts)
  }
}

class RuleService {
  async reload(opts?: RequestOptions): Promise<RuleReloadResponse> {
    return http.post<RuleReloadResponse>('/rules/reload', undefined, opts)
  }
}

class HealthService {
  async get(opts?: RequestOptions): Promise<HealthStatus> {
    try {
      return await http.get<HealthStatus>(HEALTH_URL, opts, '')
    } catch {
      return {} as HealthStatus
    }
  }
  async ping(): Promise<boolean> {
    try {
      await http.get(HEALTH_URL, { retries: 0 }, '')
      return true
    } catch { return false }
  }
}

export interface DashboardSnapshot {
  agents: Agent[]
  alerts: Alert[]
  logCount: number | string
  tasks: Task[]
  health: HealthStatus
  stats: { agentsOnline: number; totalAlerts: number; critical: number; high: number; pendingTasks: number }
}

class DashboardService {
  async snapshot(opts?: RequestOptions): Promise<DashboardSnapshot> {
    const [agents, alerts, logCountRes, tasks, health] = await Promise.all([
      _api.agents.list(undefined, opts).catch((): Agent[] => []),
      _api.alerts.list(undefined, opts).catch((): Alert[] => []),
      _api.logs.count(opts).catch((): LogCountResponse => ({ count: '—' })),
      _api.tasks.list(undefined, opts).catch((): Task[] => []),
      _api.health.get(opts).catch((): HealthStatus => ({} as HealthStatus)),
    ])
    const agentsOnline = agents.filter(a => a.status === 'online').length
    const critical = alerts.filter(a => a.severity === 'critical').length
    const high = alerts.filter(a => a.severity === 'high').length
    const pendingTasks = tasks.filter(t => t.status === 'pending' || t.status === 'running').length
    return {
      agents, alerts, logCount: logCountRes.count, tasks, health,
      stats: { agentsOnline, totalAlerts: alerts.length, critical, high, pendingTasks },
    }
  }
}

let _api: ApiClient

class ApiClient {
  readonly agents    = new AgentService()
  readonly alerts    = new AlertService()
  readonly tasks     = new TaskService()
  readonly logs      = new LogService()
  readonly cases     = new CaseService()
  readonly rules     = new RuleService()
  readonly health    = new HealthService()
  readonly dashboard = new DashboardService()
}

_api = new ApiClient()
export const api = _api
export default api