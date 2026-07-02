import { apiGet, apiPost, apiDelete } from '../../lib/api.js'

export interface ChatSession {
  id: string
  name: string
  updated_at: string
}

export type ChatRole = 'user' | 'assistant'

export interface ChatMessage {
  role: ChatRole
  content: string
  created_at: string
}

export const fetchSessions = (): Promise<{ sessions: ChatSession[] }> =>
  apiGet<{ sessions: ChatSession[] }>('/chat/sessions')

export const createSession = (name: string): Promise<{ conv_id: string; name: string }> =>
  apiPost<{ conv_id: string; name: string }>('/chat/sessions', { name })

export const sendMessage = (name: string, content: string): Promise<{ reply: string }> =>
  apiPost<{ reply: string }>(`/chat/sessions/${encodeURIComponent(name)}/message`, { content })

export const fetchMessages = (name: string, limit = 30): Promise<{ messages: ChatMessage[] }> =>
  apiGet<{ messages: ChatMessage[] }>(`/chat/sessions/${encodeURIComponent(name)}/messages?limit=${limit}`)

export const deleteSession = (name: string): Promise<{ ok: boolean }> =>
  apiDelete<{ ok: boolean }>(`/chat/sessions/${encodeURIComponent(name)}`)
