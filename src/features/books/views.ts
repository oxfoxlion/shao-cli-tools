import chalk from 'chalk'
import { clearScreen, hideCursor, registerRender } from '../../lib/screen.js'
import { waitForKey } from '../../lib/input.js'
import type { BookSummary, BookDetail, BookPick, BookmarkSummary } from './client.js'

export function readLine(prompt: string, defaultValue?: string): Promise<string | null> {
  process.stdout.write(prompt)
  if (defaultValue !== undefined) process.stdout.write(chalk.dim(` [${defaultValue}]`))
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

export type SearchAction =
  | { type: 'select'; book: BookSummary }
  | { type: 'page'; direction: 1 | -1 }
  | null

export async function showSearchResults(
  results: BookSummary[],
  count: number,
  page: number,
  hasNext: boolean,
): Promise<SearchAction> {
  if (results.length === 0) {
    clearScreen()
    hideCursor()
    process.stdout.write(chalk.bold('搜尋結果\n\n'))
    process.stdout.write(chalk.dim('找不到書籍\n\n'))
    process.stdout.write(chalk.dim('q 返回\n'))
    registerRender(() => {})
    while (true) {
      const key = await waitForKey()
      if (key === 'q' || key === 'ctrl+c' || key === 'escape' || key === 'enter') return null
    }
  }

  const total = results.length
  let selected = 0
  const ps = Math.max(3, Math.floor(((process.stdout.rows ?? 24) - 5) / 2))

  const render = () => {
    clearScreen()
    hideCursor()
    const pageLabel = hasNext || page > 1 ? chalk.dim(` 第 ${page} 頁`) : ''
    process.stdout.write(chalk.bold('搜尋結果') + pageLabel + chalk.dim(`（共 ${count} 筆）\n\n`))

    const viewStart = Math.max(0, Math.min(selected - Math.floor(ps / 2), total - ps))
    const viewEnd = Math.min(total, viewStart + ps)

    for (let i = viewStart; i < viewEnd; i++) {
      const b = results[i]
      const lang = chalk.dim(`[${b.language}]`)
      if (i === selected) {
        process.stdout.write(chalk.cyan(`  ▶ ${b.title}\n`))
        process.stdout.write(chalk.dim(`    ${b.authors} ${lang}\n\n`))
      } else {
        process.stdout.write(`    ${b.title}\n`)
        process.stdout.write(chalk.dim(`    ${b.authors} ${lang}\n\n`))
      }
    }

    const hints = ['j/k 移動', 'Enter 選擇']
    if (page > 1) hints.push('p 上頁')
    if (hasNext) hints.push('n 下頁')
    hints.push('q 返回')
    process.stdout.write(chalk.dim(hints.join('  ') + '\n'))
  }
  registerRender(render)
  render()

  while (true) {
    const key = await waitForKey()
    if (key === 'q' || key === 'ctrl+c' || key === 'escape') return null
    if ((key === 'up' || key === 'k') && selected > 0) { selected--; render() }
    if ((key === 'down' || key === 'j') && selected < total - 1) { selected++; render() }
    if (key === 'n' && hasNext) return { type: 'page', direction: 1 }
    if (key === 'p' && page > 1) return { type: 'page', direction: -1 }
    if (key === 'enter') return { type: 'select', book: results[selected] }
  }
}

export type DetailAction = 'read' | 'pick' | 'unpick' | null

export async function showBookDetail(book: BookDetail): Promise<DetailAction> {
  const render = () => {
    clearScreen()
    hideCursor()
    const cols = process.stdout.columns ?? 80
    process.stdout.write(chalk.bold(book.title) + (book.is_pick ? chalk.yellow(' ★') : '') + '\n\n')
    process.stdout.write(`作者：${book.authors}\n`)
    process.stdout.write(`語言：${book.language}\n`)
    if (book.subjects) {
      const preview = book.subjects.length > cols - 8 ? book.subjects.slice(0, cols - 9) + '…' : book.subjects
      process.stdout.write(`主題：${preview}\n`)
    }
    if (book.issued) process.stdout.write(`收錄：${book.issued}\n`)
    process.stdout.write('\n')

    const pickHint = book.is_pick ? 'x 移出書單' : 'a 加入書單'
    process.stdout.write(chalk.dim(`Enter 開始閱讀  ${pickHint}  q 返回\n`))
  }
  registerRender(render)
  render()

  while (true) {
    const key = await waitForKey()
    if (key === 'q' || key === 'ctrl+c' || key === 'escape') return null
    if (key === 'enter') return 'read'
    if (key === 'a' && !book.is_pick) return 'pick'
    if (key === 'x' && book.is_pick) return 'unpick'
  }
}

export type BookmarkAction =
  | { type: 'select'; bookmark: BookmarkSummary }
  | { type: 'remove'; bookmark: BookmarkSummary }
  | null

export async function showBookmarksList(bookmarks: BookmarkSummary[]): Promise<BookmarkAction> {
  if (bookmarks.length === 0) {
    clearScreen()
    hideCursor()
    process.stdout.write(chalk.bold('繼續閱讀\n\n'))
    process.stdout.write(chalk.dim('還沒有閱讀紀錄，開始讀一本書後會自動記住讀到哪\n\n'))
    process.stdout.write(chalk.dim('q 返回\n'))
    registerRender(() => {})
    while (true) {
      const key = await waitForKey()
      if (key === 'q' || key === 'ctrl+c' || key === 'escape' || key === 'enter') return null
    }
  }

  const total = bookmarks.length
  let selected = 0
  const ps = Math.max(3, Math.floor(((process.stdout.rows ?? 24) - 5) / 2))

  const render = () => {
    clearScreen()
    hideCursor()
    process.stdout.write(chalk.bold('繼續閱讀') + chalk.dim(`（共 ${total} 本）\n\n`))

    const viewStart = Math.max(0, Math.min(selected - Math.floor(ps / 2), total - ps))
    const viewEnd = Math.min(total, viewStart + ps)

    for (let i = viewStart; i < viewEnd; i++) {
      const b = bookmarks[i]
      const progress = b.progress_percent !== null ? chalk.yellow(` ${b.progress_percent}%`) : ''
      const date = chalk.dim(` · ${b.updated_at.slice(0, 10)}`)
      const lang = chalk.dim(`[${b.language}]`)
      if (i === selected) {
        process.stdout.write(chalk.cyan(`  ▶ ${b.title}`) + progress + date + '\n')
        process.stdout.write(chalk.dim(`    ${b.authors} ${lang}\n\n`))
      } else {
        process.stdout.write(`    ${b.title}` + progress + date + '\n')
        process.stdout.write(chalk.dim(`    ${b.authors} ${lang}\n\n`))
      }
    }

    process.stdout.write(chalk.dim('j/k 移動  Enter 續讀  x 清除書籤  q 返回\n'))
  }
  registerRender(render)
  render()

  while (true) {
    const key = await waitForKey()
    if (key === 'q' || key === 'ctrl+c' || key === 'escape') return null
    if ((key === 'up' || key === 'k') && selected > 0) { selected--; render() }
    if ((key === 'down' || key === 'j') && selected < total - 1) { selected++; render() }
    if (key === 'enter') return { type: 'select', bookmark: bookmarks[selected] }
    if (key === 'x') return { type: 'remove', bookmark: bookmarks[selected] }
  }
}

export type PickAction =
  | { type: 'select'; pick: BookPick }
  | { type: 'remove'; pick: BookPick }
  | null

export async function showPicksList(picks: BookPick[]): Promise<PickAction> {
  if (picks.length === 0) {
    clearScreen()
    hideCursor()
    process.stdout.write(chalk.bold('我的書單\n\n'))
    process.stdout.write(chalk.dim('書單是空的，從搜尋結果的書籍詳情按 a 加入\n\n'))
    process.stdout.write(chalk.dim('q 返回\n'))
    registerRender(() => {})
    while (true) {
      const key = await waitForKey()
      if (key === 'q' || key === 'ctrl+c' || key === 'escape' || key === 'enter') return null
    }
  }

  const total = picks.length
  let selected = 0
  const ps = Math.max(3, Math.floor(((process.stdout.rows ?? 24) - 5) / 2))

  const render = () => {
    clearScreen()
    hideCursor()
    process.stdout.write(chalk.bold('我的書單') + chalk.dim(`（共 ${total} 本）\n\n`))

    const viewStart = Math.max(0, Math.min(selected - Math.floor(ps / 2), total - ps))
    const viewEnd = Math.min(total, viewStart + ps)

    for (let i = viewStart; i < viewEnd; i++) {
      const p = picks[i]
      const note = p.note ? chalk.dim(` — ${p.note}`) : ''
      const lang = chalk.dim(`[${p.language}]`)
      if (i === selected) {
        process.stdout.write(chalk.cyan(`  ▶ ${p.title}`) + note + '\n')
        process.stdout.write(chalk.dim(`    ${p.authors} ${lang}\n\n`))
      } else {
        process.stdout.write(`    ${p.title}` + note + '\n')
        process.stdout.write(chalk.dim(`    ${p.authors} ${lang}\n\n`))
      }
    }

    process.stdout.write(chalk.dim('j/k 移動  Enter 開啟  x 移出書單  q 返回\n'))
  }
  registerRender(render)
  render()

  while (true) {
    const key = await waitForKey()
    if (key === 'q' || key === 'ctrl+c' || key === 'escape') return null
    if ((key === 'up' || key === 'k') && selected > 0) { selected--; render() }
    if ((key === 'down' || key === 'j') && selected < total - 1) { selected++; render() }
    if (key === 'enter') return { type: 'select', pick: picks[selected] }
    if (key === 'x') return { type: 'remove', pick: picks[selected] }
  }
}
