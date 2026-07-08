import { BASE_URL, AuthError, NetworkError } from '../../lib/api.js'
import { getNoteToolToken } from '../../lib/session.js'

const PREFIX = '/note_tool'

/**
 * Note Tool uses its own JWT / PAT bearer auth (not the shared cookie session),
 * so it has a dedicated fetch wrapper instead of lib/api.ts apiFetch.
 */
async function noteFetch<T>(method: string, path: string, body?: unknown, tokenOverride?: string): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  }

  const token = tokenOverride ?? getNoteToolToken()
  if (token) {
    headers['Authorization'] = `Bearer ${token}`
  }

  let response: Response
  try {
    response = await fetch(`${BASE_URL}${PREFIX}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch (err) {
    throw new NetworkError(`無法連線到伺服器：${(err as Error).message}`)
  }

  if (response.status === 401) throw new AuthError()
  if (!response.ok) {
    let text = ''
    try { text = await response.text() } catch { /* ignore */ }
    throw new NetworkError(`伺服器錯誤：${response.status}${text ? `\n${text}` : ''}`, response.status)
  }

  // DELETE endpoints return 204 with an empty body
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

// ─── Auth ─────────────────────────────────────────────────────────────────────

export interface NoteLoginResponse {
  message: string
  token?: string
  userId?: string
  require2FA?: boolean
}

export interface NotePat {
  id: string
  user_id: string
  name: string
  token: string
  token_prefix: string
  scopes: string[]
  expires_at: string | null
  created_at: string
}

export const noteLogin = (email: string, password: string): Promise<NoteLoginResponse> =>
  noteFetch<NoteLoginResponse>('POST', '/auth/login', { email, password })

export const noteVerify2fa = (userId: string, code: string): Promise<{ message: string; token: string }> =>
  noteFetch<{ message: string; token: string }>('POST', '/auth/2fa/verify', { userId, token: code })

/** Issue a long-lived Personal Access Token for CLI use; requires a JWT. */
export const noteIssuePat = (jwt: string, name: string, expiresInDays?: number): Promise<NotePat> =>
  noteFetch<NotePat>('POST', '/auth/tokens', {
    name,
    ...(expiresInDays !== undefined ? { expires_in_days: expiresInDays } : {}),
  }, jwt)

// ─── Cards ────────────────────────────────────────────────────────────────────

export interface NoteCard {
  id: string | number
  user_id: string
  title: string
  content: string
  created_at: string
  updated_at: string
}

export interface CardBody {
  title: string
  content: string
}

export const fetchCards = (): Promise<NoteCard[]> =>
  noteFetch<NoteCard[]>('GET', '/card/')

export const createCard = (body: CardBody): Promise<NoteCard> =>
  noteFetch<NoteCard>('POST', '/card/', body)

export const updateCard = (id: string | number, body: CardBody): Promise<NoteCard> =>
  noteFetch<NoteCard>('PUT', `/card/${id}`, body)

export const deleteCard = (id: string | number): Promise<void> =>
  noteFetch<void>('DELETE', `/card/${id}`)

// ─── Boards ───────────────────────────────────────────────────────────────────

export interface NoteBoard {
  id: number
  user_id: string
  name: string
  tags: string[]
  created_at: string
  card_count?: number
}

export interface BoardCard extends NoteCard {
  x_pos?: number
  y_pos?: number
}

export interface BoardDetail {
  board: NoteBoard
  cards: BoardCard[]
}

export interface BoardUpdateBody {
  name: string
  tags?: string[]
}

export const fetchBoards = (): Promise<NoteBoard[]> =>
  noteFetch<NoteBoard[]>('GET', '/board/')

export const createBoard = (name: string): Promise<NoteBoard> =>
  noteFetch<NoteBoard>('POST', '/board/', { name })

export const updateBoard = (id: number, body: BoardUpdateBody): Promise<NoteBoard> =>
  noteFetch<NoteBoard>('PUT', `/board/${id}`, body)

export const deleteBoard = (id: number): Promise<void> =>
  noteFetch<void>('DELETE', `/board/${id}`)

export const fetchBoardDetail = (id: number): Promise<BoardDetail> =>
  noteFetch<BoardDetail>('GET', `/board/${id}`)

export const createCardInBoard = (boardId: number, body: CardBody): Promise<{ card: NoteCard }> =>
  noteFetch<{ card: NoteCard }>('POST', `/board/${boardId}/cards`, body)

export const attachCardToBoard = (boardId: number, cardId: string | number): Promise<unknown> =>
  noteFetch<unknown>('POST', `/board/${boardId}/cards/${cardId}`)

export const removeCardFromBoard = (boardId: number, cardId: string | number): Promise<void> =>
  noteFetch<void>('DELETE', `/board/${boardId}/cards/${cardId}`)

// ─── Error helper ─────────────────────────────────────────────────────────────

/** Extract the backend `{ "message": "..." }` text from a NetworkError body. */
export function apiErrorMessage(err: unknown): string {
  if (err instanceof NetworkError) {
    const idx = err.message.indexOf('\n')
    if (idx !== -1) {
      try {
        const parsed = JSON.parse(err.message.slice(idx + 1)) as { message?: unknown }
        if (typeof parsed.message === 'string' && parsed.message !== '') return parsed.message
      } catch { /* not JSON, fall through */ }
    }
    return err.message
  }
  return '發生未知錯誤'
}
