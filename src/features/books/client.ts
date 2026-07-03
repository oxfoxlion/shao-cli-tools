import { apiGet, apiPost, apiPut, apiDelete } from '../../lib/api.js'

export interface BookSummary {
  gutenberg_id: number
  title: string
  language: string
  authors: string
  subjects: string
  bookshelves: string
  issued: string
}

export interface BookDetail extends BookSummary {
  text_cached: boolean
  is_pick: boolean
}

export interface SearchResponse {
  count: number
  page: number
  page_size: number
  results: BookSummary[]
}

export interface TextChunk {
  gutenberg_id: number
  title: string
  total_length: number
  offset: number
  limit: number
  content: string
}

export interface BookPick {
  gutenberg_id: number
  title: string
  language: string
  authors: string
  note: string | null
  added_at: string
}

export interface Bookmark {
  gutenberg_id: number
  position: number
  updated_at: string
}

export interface BookmarkSummary {
  gutenberg_id: number
  title: string
  language: string
  authors: string
  position: number
  updated_at: string
  total_length: number | null
  progress_percent: string | null
}

export const TEXT_CHUNK_SIZE = 20000

export const searchBooks = (q: string, lang?: string, page = 1): Promise<SearchResponse> => {
  const params = new URLSearchParams({ q, page: String(page) })
  if (lang) params.set('lang', lang)
  return apiGet<SearchResponse>(`/books/search?${params}`)
}

export const getBook = (gid: number): Promise<{ book: BookDetail }> =>
  apiGet<{ book: BookDetail }>(`/books/${gid}`)

export const getText = (gid: number, offset = 0, limit = TEXT_CHUNK_SIZE): Promise<TextChunk> =>
  apiGet<TextChunk>(`/books/${gid}/text?offset=${offset}&limit=${limit}`)

export const getPicks = (): Promise<{ picks: BookPick[] }> =>
  apiGet<{ picks: BookPick[] }>('/books/picks')

export const addPick = (gid: number, note?: string): Promise<{ pick: BookPick }> =>
  apiPost<{ pick: BookPick }>('/books/picks', note ? { gutenberg_id: gid, note } : { gutenberg_id: gid })

export const removePick = (gid: number): Promise<{ ok: boolean }> =>
  apiDelete<{ ok: boolean }>(`/books/picks/${gid}`)

export const getBookmarks = (): Promise<{ bookmarks: BookmarkSummary[] }> =>
  apiGet<{ bookmarks: BookmarkSummary[] }>('/books/bookmarks')

export const getBookmark = (gid: number): Promise<{ bookmark: Bookmark }> =>
  apiGet<{ bookmark: Bookmark }>(`/books/${gid}/bookmark`)

export const putBookmark = (gid: number, position: number): Promise<{ bookmark: Bookmark }> =>
  apiPut<{ bookmark: Bookmark }>(`/books/${gid}/bookmark`, { position })

export const removeBookmark = (gid: number): Promise<{ ok: boolean }> =>
  apiDelete<{ ok: boolean }>(`/books/${gid}/bookmark`)
