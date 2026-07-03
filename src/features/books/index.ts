import chalk from 'chalk'
import { clearScreen, hideCursor, showCursor, registerRender } from '../../lib/screen.js'
import { waitForKey } from '../../lib/input.js'
import { AuthError, NetworkError } from '../../lib/api.js'
import { ensureAuth } from '../../lib/auth.js'
import {
  searchBooks, getBook, getText, getPicks, addPick, removePick,
  type BookDetail,
} from './client.js'
import { readLine, showSearchResults, showBookDetail, showPicksList } from './views.js'
import { runReader } from './reader.js'

async function handleError(err: unknown): Promise<void> {
  clearScreen()
  const msg = err instanceof AuthError
    ? '登入已過期，請重新進入書庫登入'
    : err instanceof NetworkError
      ? err.message
      : '發生未預期錯誤'
  process.stdout.write(chalk.red(`\n錯誤：${msg}\n`))
  process.stdout.write(chalk.dim('按任意鍵返回...\n'))
  await waitForKey()
}

async function openBook(gid: number): Promise<void> {
  clearScreen()
  process.stdout.write(chalk.dim('載入書籍資訊...\n'))

  let book: BookDetail
  try {
    book = (await getBook(gid)).book
  } catch (err) {
    await handleError(err)
    return
  }

  while (true) {
    const action = await showBookDetail(book)
    if (!action) return

    if (action === 'read') {
      clearScreen()
      process.stdout.write(chalk.dim(book.text_cached
        ? '載入全文中...\n'
        : '載入全文中（第一次閱讀需向 Gutenberg 抓取，約需數秒）...\n'))
      try {
        const chunk = await getText(gid)
        book.text_cached = true
        await runReader(gid, book.title, chunk)
      } catch (err) {
        if (err instanceof NetworkError && err.status === 502) {
          clearScreen()
          process.stdout.write(chalk.yellow('\n此書無純文字版本\n'))
          process.stdout.write(chalk.dim('按任意鍵返回...\n'))
          await waitForKey()
        } else {
          await handleError(err)
        }
      }
    } else if (action === 'pick') {
      clearScreen()
      showCursor()
      process.stdout.write(chalk.bold('加入書單\n\n'))
      process.stdout.write(chalk.dim('Ctrl+C 取消\n\n'))
      const note = await readLine('備註（可留空）：', '')
      hideCursor()
      if (note === null) continue
      try {
        await addPick(gid, note !== '' ? note : undefined)
        book.is_pick = true
      } catch (err) {
        await handleError(err)
      }
    } else {
      try {
        await removePick(gid)
        book.is_pick = false
      } catch (err) {
        await handleError(err)
      }
    }
  }
}

async function runSearch(): Promise<void> {
  while (true) {
    clearScreen()
    showCursor()
    process.stdout.write(chalk.bold('書庫 — 搜尋\n\n'))
    process.stdout.write(chalk.dim('輸入書名或作者（Ctrl+C 返回）\n\n'))

    const keyword = await readLine('關鍵字：')
    if (keyword === null || keyword.trim() === '') { hideCursor(); return }

    const lang = await readLine('語言代碼（en、zh…，可留空）：', '')
    hideCursor()
    if (lang === null) continue

    let searchPage = 1

    while (true) {
      clearScreen()
      process.stdout.write(chalk.dim(`搜尋「${keyword}」中...\n`))

      let res
      try {
        res = await searchBooks(keyword.trim(), lang !== '' ? lang : undefined, searchPage)
      } catch (err) {
        await handleError(err)
        break
      }

      const hasNext = res.page * res.page_size < res.count
      const action = await showSearchResults(res.results, res.count, searchPage, hasNext)

      if (!action) break
      if (action.type === 'page') { searchPage += action.direction; continue }

      await openBook(action.book.gutenberg_id)
    }
  }
}

async function runPicks(): Promise<void> {
  while (true) {
    clearScreen()
    process.stdout.write(chalk.dim('載入書單...\n'))

    let picks
    try {
      picks = (await getPicks()).picks
    } catch (err) {
      await handleError(err)
      return
    }

    const action = await showPicksList(picks)
    if (!action) return

    if (action.type === 'select') {
      await openBook(action.pick.gutenberg_id)
    } else {
      clearScreen()
      process.stdout.write(chalk.yellow(`確認將「${action.pick.title}」移出書單？Enter 確認，其他鍵取消\n`))
      const confirm = await waitForKey()
      if (confirm !== 'enter') continue
      try {
        await removePick(action.pick.gutenberg_id)
      } catch (err) {
        await handleError(err)
      }
    }
  }
}

const MENU_ITEMS = ['搜尋書籍', '我的書單', '回上層'] as const
const TOTAL = MENU_ITEMS.length

export async function runBooks(): Promise<void> {
  if (!await ensureAuth('書庫需要登入（共用帳號登入）')) return

  let selected = 0

  const render = () => {
    clearScreen()
    hideCursor()
    process.stdout.write(chalk.bold('書庫\n\n'))
    MENU_ITEMS.forEach((label, i) => {
      if (i === TOTAL - 1) process.stdout.write('    ──────────\n')
      process.stdout.write(i === selected ? chalk.cyan(`  ▶ ${label}\n`) : `    ${label}\n`)
    })
    process.stdout.write(chalk.dim('\n↑↓ 移動  Enter 選擇  q 返回\n'))
  }
  registerRender(render)

  while (true) {
    render()
    const key = await waitForKey()

    if (key === 'q' || key === 'ctrl+c') break
    else if (key === 'up' || key === 'k') selected = (selected - 1 + TOTAL) % TOTAL
    else if (key === 'down' || key === 'j') selected = (selected + 1) % TOTAL
    else if (key === 'enter') {
      if (selected === 0) await runSearch()
      else if (selected === 1) await runPicks()
      else break
    }
  }
}
