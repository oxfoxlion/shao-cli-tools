import chalk from 'chalk'
import { clearScreen, hideCursor, registerRender } from '../../lib/screen.js'
import { waitForKey } from '../../lib/input.js'
import type { NoteCard, NoteBoard, BoardDetail, CardBody } from './client.js'

export function readLine(prompt: string, defaultValue?: string): Promise<string | null> {
  process.stdout.write(prompt)
  if (defaultValue !== undefined && defaultValue !== '') process.stdout.write(chalk.dim(` [${defaultValue}]`))
  process.stdout.write(' ')
  return new Promise((resolve) => {
    let buf = ''
    const onData = (data: string) => {
      if (data === '\r' || data === '\n') {
        process.stdin.off('data', onData)
        process.stdout.write('\n')
        resolve(buf.trim() !== '' ? buf.trim() : (defaultValue ?? ''))
      } else if (data === '\x03') {
        process.stdin.off('data', onData)
        resolve(null)
      } else if (data === '\x7f' || data === '\x08') {
        if (buf.length > 0) { buf = buf.slice(0, -1); process.stdout.write('\b \b') }
      } else if (data >= ' ') {
        buf += data
        process.stdout.write(data)
      }
    }
    process.stdin.on('data', onData)
  })
}

export function readSecret(prompt: string): Promise<string | null> {
  process.stdout.write(`${prompt} `)
  return new Promise((resolve) => {
    let buf = ''
    const onData = (data: string) => {
      if (data === '\r' || data === '\n') {
        process.stdin.off('data', onData)
        process.stdout.write('\n')
        resolve(buf)
      } else if (data === '\x03') {
        process.stdin.off('data', onData)
        resolve(null)
      } else if (data === '\x7f' || data === '\x08') {
        if (buf.length > 0) { buf = buf.slice(0, -1); process.stdout.write('\b \b') }
      } else if (data >= ' ') {
        buf += data
        process.stdout.write('*')
      }
    }
    process.stdin.on('data', onData)
  })
}

async function readMultiLine(label: string, defaultValue?: string): Promise<string | null> {
  process.stdout.write(`${label}${chalk.dim('（單獨一行輸入 "." 結束）')}\n`)
  if (defaultValue !== undefined && defaultValue !== '') {
    process.stdout.write(chalk.dim('（未輸入任何內容即保留原內容）\n'))
  }
  const lines: string[] = []
  while (true) {
    const line = await readLine('>')
    if (line === null) return null
    if (line === '.') break
    lines.push(line)
  }
  const text = lines.join('\n').trim()
  if (text === '' && defaultValue !== undefined) return defaultValue
  return text
}

function listPageSize(overhead: number): number {
  return Math.max(3, (process.stdout.rows ?? 24) - overhead)
}

function formatDate(iso: string): string {
  return iso.slice(0, 10)
}

function contentPreview(content: string, max = 24): string {
  const flat = content.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max)}…` : flat
}

// ─── Card list ────────────────────────────────────────────────────────────────

function formatCardLine(card: NoteCard): string {
  const preview = contentPreview(card.content)
  return `${card.title}  ${chalk.dim(formatDate(card.updated_at))}${preview ? `  ${chalk.dim(preview)}` : ''}`
}

export type CardListResult =
  | { action: 'select'; index: number }
  | { action: 'new' }
  | { action: 'back' }

export async function showCardList(cards: NoteCard[]): Promise<CardListResult> {
  // overhead: header 2 + separator 1 + 新增 1 + 返回 1 + hint 2 = 7
  const OVERHEAD = 7
  const TOTAL = cards.length + 2
  let selected = 0
  let viewOffset = 0

  const adjustView = (): void => {
    const PAGE = listPageSize(OVERHEAD)
    if (selected < cards.length) {
      if (selected < viewOffset) viewOffset = selected
      else if (selected >= viewOffset + PAGE) viewOffset = selected - PAGE + 1
      viewOffset = Math.max(0, Math.min(viewOffset, Math.max(0, cards.length - PAGE)))
    }
  }

  const render = (): void => {
    const PAGE = listPageSize(OVERHEAD)
    clearScreen()
    hideCursor()
    process.stdout.write(chalk.bold('筆記工具 — 卡片\n\n'))
    if (cards.length === 0) {
      process.stdout.write(chalk.dim('    尚無卡片\n'))
    } else {
      cards.slice(viewOffset, viewOffset + PAGE).forEach((card, vi) => {
        const i = viewOffset + vi
        process.stdout.write(i === selected ? chalk.cyan(`  ▶ ${formatCardLine(card)}\n`) : `    ${formatCardLine(card)}\n`)
      })
    }
    process.stdout.write(`    ──────────\n`)
    process.stdout.write(cards.length === selected ? chalk.cyan(`  ▶ [+ 新增卡片]\n`) : `    [+ 新增卡片]\n`)
    process.stdout.write(cards.length + 1 === selected ? chalk.cyan(`  ▶ 返回\n`) : `    返回\n`)
    const counter = cards.length > 0 && selected < cards.length ? chalk.dim(`  (${selected + 1}/${cards.length})`) : ''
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
      if (selected < cards.length) return { action: 'select', index: selected }
      if (selected === cards.length) return { action: 'new' }
      return { action: 'back' }
    }
  }
}

// ─── Card detail ──────────────────────────────────────────────────────────────

export type CardDetailAction = 'edit' | 'remove' | 'delete' | 'back'

export async function showCardDetail(card: NoteCard, isInBoard = false): Promise<CardDetailAction> {
  type MenuItem = { label: string; action: CardDetailAction; sep?: boolean }
  const items: MenuItem[] = [
    { label: '編輯', action: 'edit' },
    ...(isInBoard ? [{ label: '從白板移除', action: 'remove' as const }] : []),
    { label: '刪除卡片', action: 'delete', sep: true },
    { label: '返回', action: 'back' },
  ]
  const TOTAL = items.length
  let selected = 0

  const render = (): void => {
    clearScreen()
    hideCursor()
    process.stdout.write(chalk.bold(`${card.title}\n`))
    process.stdout.write(chalk.dim(`建立 ${formatDate(card.created_at)}  更新 ${formatDate(card.updated_at)}\n\n`))

    // cap content so the menu stays visible on small terminals
    const maxLines = Math.max(3, (process.stdout.rows ?? 24) - (TOTAL + 9))
    const lines = card.content.split('\n')
    lines.slice(0, maxLines).forEach((line) => process.stdout.write(`  ${line}\n`))
    if (lines.length > maxLines) process.stdout.write(chalk.dim(`  …（還有 ${lines.length - maxLines} 行）\n`))

    process.stdout.write('\n')
    items.forEach((m, i) => {
      if (m.sep) process.stdout.write(`    ──────────\n`)
      process.stdout.write(i === selected ? chalk.cyan(`  ▶ ${m.label}\n`) : `    ${m.label}\n`)
    })
    process.stdout.write(chalk.dim('\n↑↓ 移動  Enter 選擇  q 返回\n'))
  }
  registerRender(render)

  while (true) {
    render()
    const key = await waitForKey()
    if (key === 'up') selected = (selected - 1 + TOTAL) % TOTAL
    else if (key === 'down') selected = (selected + 1) % TOTAL
    else if (key === 'q' || key === 'ctrl+c') return 'back'
    else if (key === 'enter') return items[selected].action
  }
}

// ─── Card form ────────────────────────────────────────────────────────────────

export async function showCardForm(existing?: NoteCard): Promise<CardBody | null> {
  clearScreen()
  process.stdout.write(chalk.bold(`${existing !== undefined ? '編輯' : '新增'}卡片\n\n`))
  process.stdout.write(chalk.dim('每個步驟按 Ctrl+C 取消\n\n'))

  const title = await readLine('標題：', existing?.title)
  if (title === null || title.trim() === '') return null

  const content = await readMultiLine('內容', existing?.content)
  if (content === null) return null

  return { title: title.trim(), content }
}

// ─── Card picker（加入既有卡片用） ────────────────────────────────────────────

export async function showCardPicker(cards: NoteCard[]): Promise<number | null> {
  // overhead: header 2 + separator 1 + 取消 1 + hint 2 = 6
  const OVERHEAD = 6
  const TOTAL = cards.length + 1
  let selected = 0
  let viewOffset = 0

  const adjustView = (): void => {
    const PAGE = listPageSize(OVERHEAD)
    if (selected < cards.length) {
      if (selected < viewOffset) viewOffset = selected
      else if (selected >= viewOffset + PAGE) viewOffset = selected - PAGE + 1
      viewOffset = Math.max(0, Math.min(viewOffset, Math.max(0, cards.length - PAGE)))
    }
  }

  const render = (): void => {
    const PAGE = listPageSize(OVERHEAD)
    clearScreen()
    hideCursor()
    process.stdout.write(chalk.bold('筆記工具 — 選擇要加入的卡片\n\n'))
    cards.slice(viewOffset, viewOffset + PAGE).forEach((card, vi) => {
      const i = viewOffset + vi
      process.stdout.write(i === selected ? chalk.cyan(`  ▶ ${formatCardLine(card)}\n`) : `    ${formatCardLine(card)}\n`)
    })
    process.stdout.write(`    ──────────\n`)
    process.stdout.write(cards.length === selected ? chalk.cyan(`  ▶ 取消\n`) : `    取消\n`)
    const counter = selected < cards.length ? chalk.dim(`  (${selected + 1}/${cards.length})`) : ''
    process.stdout.write(chalk.dim('\n↑↓ 移動  Enter 選擇  q 取消') + counter + '\n')
  }
  registerRender(render)

  while (true) {
    render()
    const key = await waitForKey()
    if (key === 'up') { selected = (selected - 1 + TOTAL) % TOTAL; adjustView() }
    else if (key === 'down') { selected = (selected + 1) % TOTAL; adjustView() }
    else if (key === 'q' || key === 'ctrl+c') return null
    else if (key === 'enter') return selected < cards.length ? selected : null
  }
}

// ─── Board list ───────────────────────────────────────────────────────────────

function formatBoardLine(board: NoteBoard): string {
  const tags = board.tags.length > 0 ? `  ${chalk.dim(board.tags.map((t) => `#${t}`).join(' '))}` : ''
  const count = board.card_count !== undefined ? `  ${chalk.dim(`${board.card_count} 張卡片`)}` : ''
  return `${board.name}${tags}${count}`
}

export type BoardListResult =
  | { action: 'select'; index: number }
  | { action: 'new' }
  | { action: 'back' }

export async function showBoardList(boards: NoteBoard[]): Promise<BoardListResult> {
  // overhead: header 2 + separator 1 + 新增 1 + 返回 1 + hint 2 = 7
  const OVERHEAD = 7
  const TOTAL = boards.length + 2
  let selected = 0
  let viewOffset = 0

  const adjustView = (): void => {
    const PAGE = listPageSize(OVERHEAD)
    if (selected < boards.length) {
      if (selected < viewOffset) viewOffset = selected
      else if (selected >= viewOffset + PAGE) viewOffset = selected - PAGE + 1
      viewOffset = Math.max(0, Math.min(viewOffset, Math.max(0, boards.length - PAGE)))
    }
  }

  const render = (): void => {
    const PAGE = listPageSize(OVERHEAD)
    clearScreen()
    hideCursor()
    process.stdout.write(chalk.bold('筆記工具 — 白板\n\n'))
    if (boards.length === 0) {
      process.stdout.write(chalk.dim('    尚無白板\n'))
    } else {
      boards.slice(viewOffset, viewOffset + PAGE).forEach((board, vi) => {
        const i = viewOffset + vi
        process.stdout.write(i === selected ? chalk.cyan(`  ▶ ${formatBoardLine(board)}\n`) : `    ${formatBoardLine(board)}\n`)
      })
    }
    process.stdout.write(`    ──────────\n`)
    process.stdout.write(boards.length === selected ? chalk.cyan(`  ▶ [+ 新增白板]\n`) : `    [+ 新增白板]\n`)
    process.stdout.write(boards.length + 1 === selected ? chalk.cyan(`  ▶ 返回\n`) : `    返回\n`)
    const counter = boards.length > 0 && selected < boards.length ? chalk.dim(`  (${selected + 1}/${boards.length})`) : ''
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
      if (selected < boards.length) return { action: 'select', index: selected }
      if (selected === boards.length) return { action: 'new' }
      return { action: 'back' }
    }
  }
}

// ─── Board form ───────────────────────────────────────────────────────────────

export interface BoardFormData {
  name: string
  tags?: string[]
}

export async function showBoardForm(existing?: NoteBoard): Promise<BoardFormData | null> {
  clearScreen()
  process.stdout.write(chalk.bold(`${existing !== undefined ? '編輯' : '新增'}白板\n\n`))
  process.stdout.write(chalk.dim('每個步驟按 Ctrl+C 取消\n\n'))

  const name = await readLine('名稱：', existing?.name)
  if (name === null || name.trim() === '') return null
  if (existing === undefined) return { name: name.trim() }

  const tagsInput = await readLine('標籤（逗號分隔，可空白）：', existing.tags.join(','))
  if (tagsInput === null) return null
  const tags = tagsInput.split(',').map((t) => t.trim()).filter((t) => t !== '')
  return { name: name.trim(), tags }
}

// ─── Board detail ─────────────────────────────────────────────────────────────

export type BoardDetailResult =
  | { action: 'card'; index: number }
  | { action: 'newCard' }
  | { action: 'attachCard' }
  | { action: 'edit' }
  | { action: 'delete' }
  | { action: 'back' }

export async function showBoardDetail(detail: BoardDetail): Promise<BoardDetailResult> {
  const { board, cards } = detail
  const ACTIONS: { label: string; result: BoardDetailResult }[] = [
    { label: '[+ 新增卡片]', result: { action: 'newCard' } },
    { label: '[+ 加入既有卡片]', result: { action: 'attachCard' } },
    { label: '編輯白板', result: { action: 'edit' } },
    { label: '刪除白板', result: { action: 'delete' } },
    { label: '返回', result: { action: 'back' } },
  ]
  // overhead: header 3 + separator 1 + actions 5 + hint 2 = 11
  const OVERHEAD = 11
  const TOTAL = cards.length + ACTIONS.length
  let selected = 0
  let viewOffset = 0

  const adjustView = (): void => {
    const PAGE = listPageSize(OVERHEAD)
    if (selected < cards.length) {
      if (selected < viewOffset) viewOffset = selected
      else if (selected >= viewOffset + PAGE) viewOffset = selected - PAGE + 1
      viewOffset = Math.max(0, Math.min(viewOffset, Math.max(0, cards.length - PAGE)))
    }
  }

  const render = (): void => {
    const PAGE = listPageSize(OVERHEAD)
    clearScreen()
    hideCursor()
    process.stdout.write(chalk.bold(`白板 — ${board.name}\n`))
    const tags = board.tags.length > 0 ? board.tags.map((t) => `#${t}`).join(' ') : '（無標籤）'
    process.stdout.write(chalk.dim(`${tags}  共 ${cards.length} 張卡片\n\n`))

    if (cards.length === 0) {
      process.stdout.write(chalk.dim('    白板上沒有卡片\n'))
    } else {
      cards.slice(viewOffset, viewOffset + PAGE).forEach((card, vi) => {
        const i = viewOffset + vi
        process.stdout.write(i === selected ? chalk.cyan(`  ▶ ${formatCardLine(card)}\n`) : `    ${formatCardLine(card)}\n`)
      })
    }
    process.stdout.write(`    ──────────\n`)
    ACTIONS.forEach((a, ai) => {
      const i = cards.length + ai
      process.stdout.write(i === selected ? chalk.cyan(`  ▶ ${a.label}\n`) : `    ${a.label}\n`)
    })
    const counter = cards.length > 0 && selected < cards.length ? chalk.dim(`  (${selected + 1}/${cards.length})`) : ''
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
      if (selected < cards.length) return { action: 'card', index: selected }
      return ACTIONS[selected - cards.length].result
    }
  }
}
