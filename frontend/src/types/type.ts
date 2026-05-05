export type AgentStatus = 'online' | 'offline' | 'idle'

export interface Agent {
  agent_id: string
  hostname: string
  ip_address: string
  username: string
  os_info: string
  status: AgentStatus
  is_admin: boolean
  last_seen: string
  first_seen: string
}

export type Severity = 'critical' | 'high' | 'medium' | 'low'

export interface Alert {
  id: number
  rule_name: string
  description: string
  severity: Severity
  mitre_technique: string
  timestamp: string
  resolved: boolean
  agent_id?: string
}

export type TaskStatus = 'pending' | 'running' | 'done' | 'failed'
export type TaskType = 'collect' | 'query' | 'artifact' | 'safe_shell'

export interface Task {
  task_id: string
  agent_id: string
  task_type: TaskType
  command: string
  status: TaskStatus
  result?: unknown
  error?: string
  created_at: string
  completed_at?: string
}

export interface LogEvent {
  id: number
  timestamp: string
  hostname: string
  source: string
  event_id: string
  message: string
  raw_data?: Record<string, unknown>
}

export interface HealthStatus {
  sigma_enabled: boolean
  sigma_rules: number
  ioc_enabled: boolean
  ioc_db_size: number
  agents_online: number
  sigma_by_level?: Record<string, number>
}

export interface TimelineEvent {
  timestamp: string
  event_type: string
  source_host: string
  is_gap: boolean
  details?: {
    severity?: number
    tactic?: string
    message?: string
    event_id?: string
    reason?: string
  }
}

export interface TimelineData {
  timeline: TimelineEvent[]
  attack_chain: Record<string, unknown>
}

export interface Case {
  id: string
  name: string
}

export interface WsMessage {
  type: 'new_alert' | 'agent_new' | 'agent_checkin' | 'task_done' | 'log_count'
  alert?: Alert
  agent?: Agent
  task_id?: string
  status?: string
  result?: any
  error?: string
  count?: number
}