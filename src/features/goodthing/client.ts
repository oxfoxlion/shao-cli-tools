import { apiGet, apiPost, apiPatch, apiDelete } from '../../lib/api.js'

export interface Entry {
  id: string
  user_id: string | null
  nickname: string
  content: string
  date: string
  mood_temperature: number
  hide_from_global_feed: boolean
  skip_discord_notification: boolean
  created_at: string
}

export interface StreakSummary {
  current_streak: number
  longest_streak: number
  next_badge_days: number | null
  badges: Array<{ days: 7 | 14 | 28 | 50 | 100; earned: boolean }>
}

export interface ProfileResponse {
  profile: {
    month: string
    total_entries: number
    last_entry_at: string | null
    active_dates_this_month: string[]
    month_entries: Entry[]
    recent_entries: Entry[]
    streak_summary: StreakSummary
  }
}

export interface CreateEntryBody {
  content: string
  date: string
  nickname?: string
  mood_temperature?: number
  hide_from_global_feed?: boolean
}

export const fetchProfile = (month?: string): Promise<ProfileResponse> =>
  apiGet<ProfileResponse>(`/good_calendar/auth/profile${month ? `?month=${month}` : ''}`)

export const fetchEntries = (): Promise<{ entries: Entry[] }> =>
  apiGet<{ entries: Entry[] }>('/good_calendar/entries')

export const createEntry = (body: CreateEntryBody): Promise<{ entry: Entry }> =>
  apiPost<{ entry: Entry }>('/good_calendar/entries', body)

export const updateEntry = (id: string, body: Partial<CreateEntryBody>): Promise<{ entry: Entry }> =>
  apiPatch<{ entry: Entry }>(`/good_calendar/entries/${id}`, body)

export const deleteEntry = (id: string): Promise<{ deleted: boolean }> =>
  apiDelete<{ deleted: boolean }>(`/good_calendar/entries/${id}`)
