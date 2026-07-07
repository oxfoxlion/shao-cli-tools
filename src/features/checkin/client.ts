import { apiGet, apiPost, apiPatch, apiDelete, NetworkError } from '../../lib/api.js'

export interface Program {
  id: string
  start_date: string
  end_date: string
  total_weeks: number
  current_week: number
  is_ended: boolean
  timezone: string
  strategy_count: number
}

export type StrategyType = 'binary' | 'accumulative'

export interface WeeklyProgress {
  target_count: number
  completed_days: number
}

export interface Strategy {
  id: string
  name: string
  type: StrategyType
  target: number
  unit: string
  days?: string
  weeks?: string
  weekly_target_count: number | null
  schedule_label: string
}

export interface CheckinLog {
  id: string
  strategy_id: string
  log_date: string
  amount: number
  note: string | null
}

export interface SubmitLogResponse {
  log: CheckinLog
  today_total: number
  expected: number
  percent: number
  is_scheduled_today: boolean
  weekly: WeeklyProgress | null
}

export interface TodayStrategyProgress {
  id: string
  name: string
  type?: StrategyType
  unit?: string
  schedule_label?: string
  is_scheduled_today?: boolean
  today_total?: number
  expected?: number
  percent?: number
  weekly?: WeeklyProgress | null
}

export interface TodayResponse {
  date?: string
  week?: number
  strategies: TodayStrategyProgress[]
}

export interface WeekStrategyProgress {
  id: string
  name: string
  type?: StrategyType
  unit?: string
  schedule_label?: string
  expected_days?: number
  completed_days?: number
  expected?: number
  actual?: number
  effective?: number
  percent?: number
}

export interface WeekResponse {
  week?: number
  start_date?: string
  end_date?: string
  strategies: WeekStrategyProgress[]
}

export interface StrategyBody {
  name?: string
  type?: StrategyType
  target?: number
  unit?: string
  days?: string
  per_week?: number
  weeks?: string
}

export interface SubmitLogBody {
  amount?: number
  note?: string
}

// ─── API calls ────────────────────────────────────────────────────────────────

export const fetchProgram = (): Promise<{ program: Program }> =>
  apiGet<{ program: Program }>('/checkin/program')

export const fetchStrategies = (): Promise<{ strategies: Strategy[] }> =>
  apiGet<{ strategies: Strategy[] }>('/checkin/strategies')

export const createStrategy = (body: StrategyBody): Promise<{ strategy: Strategy }> =>
  apiPost<{ strategy: Strategy }>('/checkin/strategies', body)

export const updateStrategy = (id: string, body: StrategyBody): Promise<{ strategy: Strategy }> =>
  apiPatch<{ strategy: Strategy }>(`/checkin/strategies/${id}`, body)

export const deleteStrategy = (id: string): Promise<{ message: string }> =>
  apiDelete<{ message: string }>(`/checkin/strategies/${id}`)

export const submitLog = (strategyId: string, body: SubmitLogBody): Promise<SubmitLogResponse> =>
  apiPost<SubmitLogResponse>(`/checkin/strategies/${strategyId}/logs`, body)

export const fetchToday = (): Promise<TodayResponse> =>
  apiGet<TodayResponse>('/checkin/today')

export const fetchWeek = (): Promise<WeekResponse> =>
  apiGet<WeekResponse>('/checkin/week')

// ─── Error helper ─────────────────────────────────────────────────────────────

/** Extract the backend `{ "error": "..." }` message from a NetworkError body. */
export function apiErrorMessage(err: unknown): string {
  if (err instanceof NetworkError) {
    const idx = err.message.indexOf('\n')
    if (idx !== -1) {
      try {
        const parsed = JSON.parse(err.message.slice(idx + 1)) as { error?: unknown }
        if (typeof parsed.error === 'string' && parsed.error !== '') return parsed.error
      } catch { /* not JSON, fall through */ }
    }
    return err.message
  }
  return '發生未知錯誤'
}
