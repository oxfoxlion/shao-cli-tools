import chalk from 'chalk'
import { clearScreen, hideCursor, registerRender } from '../../lib/screen.js'
import { waitForKey } from '../../lib/input.js'
import type { ChatSession, ChatMessage } from './client.js'

// CJK / full-width characters render as 2 terminal columns; treating them as 1 (like raw
// .length does) under-counts wrapped row height and breaks cursor-based redraw math.
function charWidth(codePoint: number): number {
  if (
    (codePoint >= 0x1100 && codePoint <= 0x115f) ||
    codePoint === 0x2329 || codePoint === 0x232a ||
    (codePoint >= 0x2e80 && codePoint <= 0xa4cf && codePoint !== 0x303f) ||
    (codePoint >= 0xac00 && codePoint <= 0xd7a3) ||
    (codePoint >= 0xf900 && codePoint <= 0xfaff) ||
    (codePoint >= 0xfe30 && codePoint <= 0xfe6f) ||
    (codePoint >= 0xff00 && codePoint <= 0xff60) ||
    (codePoint >= 0xffe0 && codePoint <= 0xffe6) ||
    (codePoint >= 0x20000 && codePoint <= 0x3fffd)
  ) return 2
  return 1
}

function stringWidth(str: string): number {
  let width = 0
  for (const ch of str) width += charWidth(ch.codePointAt(0) ?? 0)
  return width
}

export async function readLine(prompt: string, defaultValue?: string): Promise<string | null> {
  const hint = defaultValue !== undefined && defaultValue !== '' ? ` [${defaultValue}]` : ''
  let buf = ''
  let prevRows = 1

  // Redraw from scratch on every keystroke — per-key `\b \b` erasing only clears within
  // the current terminal row, so it gets stuck once typed text wraps onto a second row.
  const draw = (): void => {
    const cols = process.stdout.columns ?? 80
    if (prevRows > 1) process.stdout.write(`\x1b[${prevRows - 1}A`)
    process.stdout.write('\r\x1b[0J')
    process.stdout.write(`${prompt} ${buf}`)
    const shownHint = buf === '' ? hint : ''
    if (shownHint) process.stdout.write(chalk.dim(shownHint))
    const visibleLen = stringWidth(prompt) + 1 + stringWidth(buf) + stringWidth(shownHint)
    prevRows = Math.max(1, Math.ceil(visibleLen / cols))
  }
  draw()

  return new Promise((resolve) => {
    const onData = (data: string) => {
      if (data === '\r' || data === '\n') {
        process.stdin.off('data', onData)
        process.stdout.write('\n')
        resolve(buf.trim() !== '' ? buf.trim() : (defaultValue ?? ''))
      } else if (data === '\x03') {
        process.stdin.off('data', onData)
        resolve(null)
      } else if (data === '\x7f' || data === '\x08') {
        if (buf.length > 0) { buf = buf.slice(0, -1); draw() }
      } else if (data === '\x1b') {
        if (buf.length > 0) { buf = ''; draw() }
      } else if (data >= ' ') {
        buf += data
        draw()
      }
    }
    process.stdin.on('data', onData)
  })
}

function wrapText(text: string, maxCols: number): string[] {
  const lines: string[] = []
  let current = ''
  let width = 0
  for (const ch of text) {
    const w = charWidth(ch.codePointAt(0) ?? 0)
    if (width + w > maxCols && current !== '') {
      lines.push(current)
      current = ''
      width = 0
    }
    current += ch
    width += w
  }
  lines.push(current)
  return lines.length > 0 ? lines : ['']
}

function listPageSize(overhead: number): number {
  return Math.max(3, (process.stdout.rows ?? 24) - overhead)
}

interface DisplayLine {
  role: 'user' | 'assistant'
  text: string
}

function buildDisplayLines(messages: ChatMessage[], cols: number): DisplayLine[] {
  const lines: DisplayLine[] = []
  for (const msg of messages) {
    const prefix = msg.role === 'user' ? '你：' : 'AI：'
    const prefixWidth = stringWidth(prefix)
    const wrapped = wrapText(msg.content, Math.max(10, cols - prefixWidth))
    wrapped.forEach((line, i) => {
      lines.push({ role: msg.role, text: i === 0 ? `${prefix}${line}` : `${' '.repeat(prefixWidth)}${line}` })
    })
  }
  return lines
}

// header 2 + scroll-indicator 1 + status 1 + hint 1 + input 1
const CHAT_SCREEN_OVERHEAD = 6

function chatWindowSize(): number {
  return Math.max(3, (process.stdout.rows ?? 24) - CHAT_SCREEN_OVERHEAD)
}

export interface ChatScreenOptions {
  scrollOffset?: number
  statusText?: string
  inputBuf?: string
}

// Returns the scroll offset actually applied (clamped to the available range), so an
// interactive caller can keep its own state in sync with what's on screen.
export function renderChatScreen(sessionName: string, messages: ChatMessage[], opts: ChatScreenOptions = {}): number {
  const cols = process.stdout.columns ?? 80
  const windowSize = chatWindowSize()
  clearScreen()
  process.stdout.write(chalk.bold(`AI 對話 — ${sessionName}\n\n`))

  const lines = buildDisplayLines(messages, cols - 2)
  const maxOffset = Math.max(0, lines.length - windowSize)
  const offset = Math.min(Math.max(0, opts.scrollOffset ?? 0), maxOffset)
  const endIdx = lines.length - offset
  const startIdx = Math.max(0, endIdx - windowSize)
  const visible = lines.slice(startIdx, endIdx)

  if (visible.length === 0) {
    process.stdout.write(chalk.dim('（尚無對話紀錄，直接輸入訊息開始）\n'))
  } else {
    visible.forEach((l) => {
      process.stdout.write((l.role === 'user' ? chalk.cyan(l.text) : l.text) + '\n')
    })
  }
  for (let i = visible.length; i < windowSize; i++) process.stdout.write('\n')

  process.stdout.write(startIdx > 0 || endIdx < lines.length
    ? chalk.dim(`↑↓ 捲動（上方還有 ${startIdx} 行／下方還有 ${lines.length - endIdx} 行）\n`)
    : '\n')
  process.stdout.write(opts.statusText ? chalk.dim(`${opts.statusText}\n`) : '\n')
  process.stdout.write(chalk.dim('↑↓ 捲動紀錄  /history 完整紀錄  /clear 清除對話  Esc 清空輸入  Ctrl+C 返回\n'))
  process.stdout.write(`> ${opts.inputBuf ?? ''}`)

  return offset
}

export type ChatPromptResult =
  | { type: 'submit'; text: string }
  | { type: 'cancel' }

export async function promptChatMessage(sessionName: string, messages: ChatMessage[]): Promise<ChatPromptResult> {
  let buf = ''
  let scrollOffset = 0

  const draw = (): void => {
    scrollOffset = renderChatScreen(sessionName, messages, { scrollOffset, inputBuf: buf })
  }
  registerRender(draw)
  draw()

  return new Promise((resolve) => {
    const onData = (data: string) => {
      if (data === '\r' || data === '\n') {
        process.stdin.off('data', onData)
        resolve({ type: 'submit', text: buf.trim() })
      } else if (data === '\x03') {
        process.stdin.off('data', onData)
        resolve({ type: 'cancel' })
      } else if (data === '\x7f' || data === '\x08') {
        if (buf.length > 0) { buf = buf.slice(0, -1); draw() }
      } else if (data === '\x1b[A') {
        scrollOffset += 1
        draw()
      } else if (data === '\x1b[B') {
        scrollOffset = Math.max(0, scrollOffset - 1)
        draw()
      } else if (data === '\x1b') {
        if (buf.length > 0) { buf = ''; draw() }
      } else if (data >= ' ') {
        buf += data
        draw()
      }
    }
    process.stdin.on('data', onData)
  })
}

export type SessionListResult =
  | { action: 'select'; index: number }
  | { action: 'new' }
  | { action: 'back' }

export async function showSessionList(sessions: ChatSession[]): Promise<SessionListResult> {
  // overhead: header 2 + separator 1 + 新增 1 + 返回 1 + hint 2 = 7
  const OVERHEAD = 7
  const TOTAL = sessions.length + 2
  let selected = 0
  let viewOffset = 0

  const formatUpdatedAt = (iso: string): string => {
    const d = new Date(iso)
    return d.toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
  }

  const adjustView = (): void => {
    const PAGE = listPageSize(OVERHEAD)
    if (selected < sessions.length) {
      if (selected < viewOffset) viewOffset = selected
      else if (selected >= viewOffset + PAGE) viewOffset = selected - PAGE + 1
      viewOffset = Math.max(0, Math.min(viewOffset, Math.max(0, sessions.length - PAGE)))
    }
  }

  const render = (): void => {
    const PAGE = listPageSize(OVERHEAD)
    clearScreen()
    hideCursor()
    process.stdout.write(chalk.bold('AI 對話 — 選擇對話\n\n'))
    if (sessions.length === 0) {
      process.stdout.write(chalk.dim('    尚無對話\n'))
    } else {
      sessions.slice(viewOffset, viewOffset + PAGE).forEach((s, vi) => {
        const i = viewOffset + vi
        const time = chalk.dim(`  ${formatUpdatedAt(s.updated_at)}`)
        process.stdout.write(i === selected ? chalk.cyan(`  ▶ ${s.name}`) + time + '\n' : `    ${s.name}` + time + '\n')
      })
    }
    process.stdout.write(`    ──────────\n`)
    process.stdout.write(sessions.length === selected ? chalk.cyan(`  ▶ [+ 新對話]\n`) : `    [+ 新對話]\n`)
    process.stdout.write(sessions.length + 1 === selected ? chalk.cyan(`  ▶ 返回\n`) : `    返回\n`)
    const counter = sessions.length > 0 && selected < sessions.length ? chalk.dim(`  (${selected + 1}/${sessions.length})`) : ''
    process.stdout.write(chalk.dim('\n↑↓ 移動  Enter 選擇  q 返回') + counter + '\n')
  }
  registerRender(render)

  while (true) {
    render()
    const key = await waitForKey()
    if (key === 'up') { selected = (selected - 1 + TOTAL) % TOTAL; adjustView() }
    else if (key === 'down') { selected = (selected + 1) % TOTAL; adjustView() }
    else if (key === 'q' || key === 'ctrl+c') return { action: 'back' }
    else if (key === 'enter') {
      if (selected < sessions.length) return { action: 'select', index: selected }
      if (selected === sessions.length) return { action: 'new' }
      return { action: 'back' }
    }
  }
}

export async function showFullHistory(sessionName: string, messages: ChatMessage[]): Promise<void> {
  const cols = process.stdout.columns ?? 80
  const lines = buildDisplayLines(messages, cols - 2)
  // overhead: header 2 + blank 1 + hint 1 = 4
  const OVERHEAD = 4
  let offset = Math.max(0, lines.length - listPageSize(OVERHEAD))

  const render = (): void => {
    const PAGE = listPageSize(OVERHEAD)
    clearScreen()
    hideCursor()
    process.stdout.write(chalk.bold(`AI 對話 — ${sessionName}（完整紀錄）\n\n`))
    if (lines.length === 0) {
      process.stdout.write(chalk.dim('（尚無對話紀錄）\n'))
    } else {
      lines.slice(offset, offset + PAGE).forEach((l) => {
        process.stdout.write((l.role === 'user' ? chalk.cyan(l.text) : l.text) + '\n')
      })
    }
    process.stdout.write(chalk.dim('\n↑↓ 捲動  q 返回\n'))
  }
  registerRender(render)

  while (true) {
    render()
    const key = await waitForKey()
    const PAGE = listPageSize(OVERHEAD)
    if (key === 'q' || key === 'ctrl+c' || key === 'enter') return
    else if (key === 'up') offset = Math.max(0, offset - 1)
    else if (key === 'down') offset = Math.min(Math.max(0, lines.length - PAGE), offset + 1)
  }
}
