import chalk from 'chalk'
import { clearScreen, hideCursor, showCursor, registerRender } from '../../lib/screen.js'
import { waitForKey } from '../../lib/input.js'
import { AuthError, NetworkError } from '../../lib/api.js'
import { ensureAuth } from '../../lib/auth.js'
import {
  fetchBooks, fetchChapter, searchVerses,
  fetchPlans, fetchUserPlans, startUserPlan,
  fetchTodayReading, markDayComplete,
  fetchAnnotations, createAnnotation, deleteAnnotation,
  type Annotation, type UserPlan,
} from './client.js'
import {
  readLine, showBooks, showChapterSelect, showChapter,
  showSearchResults, showPlanSelect, showUserPlanMenu,
  showTodayReading, showAnnotationList, showVersionSelect,
  type TodayReadingResult,
} from './views.js'
import type { BibleVersion } from './client.js'

async function runBrowse(version: BibleVersion): Promise<void> {
  clearScreen()
  process.stdout.write(chalk.dim('載入書卷列表...\n'))

  let books
  try {
    const res = await fetchBooks(version)
    books = res.books
  } catch (err) {
    process.stdout.write(chalk.red(`\n錯誤：${err instanceof NetworkError ? err.message : '無法載入書卷'}\n`))
    process.stdout.write(chalk.dim('按任意鍵返回...\n'))
    await waitForKey()
    return
  }

  while (true) {
    const book = await showBooks(books)
    if (!book) return

    const chapterNum = await showChapterSelect(book)
    if (!chapterNum) continue

    clearScreen()
    process.stdout.write(chalk.dim('載入章節...\n'))

    let chapterData
    try {
      const res = await fetchChapter(book.id, chapterNum, version)
      chapterData = res.chapter
    } catch (err) {
      process.stdout.write(chalk.red(`\n錯誤：${err instanceof NetworkError ? err.message : '無法載入章節'}\n`))
      process.stdout.write(chalk.dim('按任意鍵返回...\n'))
      await waitForKey()
      continue
    }

    let annotations: Annotation[] = []
    try {
      const res = await fetchAnnotations(book.id, chapterNum)
      annotations = res.annotations
    } catch {
      // Best effort — show chapter without annotation markers if not logged in
    }

    while (true) {
      const action = await showChapter(chapterData, annotations, { version })
      if (!action) break
      if (action.type !== 'annotate') continue

      clearScreen()
      showCursor()
      process.stdout.write(chalk.bold(`新增節次註記 — ${chapterData.book_name} ${chapterNum}:${action.verse}\n\n`))

      const note = await readLine('內容 (最多 1000 字)：')
      hideCursor()

      if (!note || note.trim() === '') continue

      if (note.length > 1000) {
        clearScreen()
        process.stdout.write(chalk.red('內容不能超過 1000 字\n'))
        process.stdout.write(chalk.dim('按任意鍵返回...\n'))
        await waitForKey()
        continue
      }

      clearScreen()
      process.stdout.write(chalk.dim('儲存中...\n'))
      try {
        await createAnnotation({ book_id: book.id, chapter: chapterNum, verse: action.verse, note: note.trim() })
        const res = await fetchAnnotations(book.id, chapterNum)
        annotations = res.annotations
        process.stdout.write(chalk.green('✓ 註記已儲存\n'))
        process.stdout.write(chalk.dim('按任意鍵返回...\n'))
        await waitForKey()
      } catch (err) {
        if (err instanceof AuthError) {
          process.stdout.write(chalk.yellow('請先登入才能新增註記\n'))
        } else {
          process.stdout.write(chalk.red(`\n錯誤：${err instanceof NetworkError ? err.message : '無法儲存'}\n`))
        }
        process.stdout.write(chalk.dim('按任意鍵返回...\n'))
        await waitForKey()
      }
    }
  }
}

async function runSearch(version: BibleVersion): Promise<void> {
  while (true) {
    clearScreen()
    showCursor()
    process.stdout.write(chalk.bold('搜尋節次\n\n'))

    const keyword = await readLine('關鍵字（至少 2 個字，q 返回）：')
    hideCursor()

    if (keyword === null || keyword === 'q' || keyword === '') return
    if (keyword.length < 2) {
      clearScreen()
      process.stdout.write(chalk.red('關鍵字至少需要 2 個字\n'))
      process.stdout.write(chalk.dim('按任意鍵重試...\n'))
      await waitForKey()
      continue
    }

    clearScreen()
    process.stdout.write(chalk.dim(`搜尋「${keyword}」中...\n`))

    try {
      const res = await searchVerses(keyword, version)
      await showSearchResults(keyword, res.count, res.verses)
    } catch (err) {
      process.stdout.write(chalk.red(`\n錯誤：${err instanceof NetworkError ? err.message : '搜尋失敗'}\n`))
      process.stdout.write(chalk.dim('按任意鍵返回...\n'))
      await waitForKey()
    }
  }
}

async function doMarkComplete(planId: string, day: number): Promise<void> {
  clearScreen()
  process.stdout.write(chalk.dim('記錄完成...\n'))
  try {
    const res = await markDayComplete(planId, day)
    if (res.already_completed) {
      process.stdout.write(chalk.yellow('今日已記錄過完成\n'))
    } else {
      process.stdout.write(chalk.green(`✓ 第 ${day} 天完成！\n`))
    }
  } catch (err) {
    process.stdout.write(chalk.red(`\n錯誤：${err instanceof NetworkError ? err.message : '記錄失敗'}\n`))
  }
  process.stdout.write(chalk.dim('按任意鍵返回...\n'))
  await waitForKey()
}

async function runPlans(version: BibleVersion): Promise<void> {
  if (!await ensureAuth('讀經計劃和節次註記需要帳號（共用帳號登入）')) return

  while (true) {
    clearScreen()
    process.stdout.write(chalk.dim('載入讀經計劃...\n'))

    let userPlans: UserPlan[]
    try {
      const res = await fetchUserPlans()
      userPlans = res.plans
    } catch (err) {
      process.stdout.write(chalk.red(`\n錯誤：${err instanceof NetworkError ? err.message : '載入失敗'}\n`))
      process.stdout.write(chalk.dim('按任意鍵返回...\n'))
      await waitForKey()
      return
    }

    const action = await showUserPlanMenu(userPlans)
    if (!action) return

    if (action.type === 'new') {
      clearScreen()
      process.stdout.write(chalk.dim('載入可用計劃...\n'))

      let plans
      try {
        const res = await fetchPlans()
        plans = res.plans
      } catch (err) {
        process.stdout.write(chalk.red(`\n錯誤：${err instanceof NetworkError ? err.message : '載入失敗'}\n`))
        process.stdout.write(chalk.dim('按任意鍵返回...\n'))
        await waitForKey()
        continue
      }

      const plan = await showPlanSelect(plans)
      if (!plan) continue

      clearScreen()
      showCursor()
      process.stdout.write(chalk.bold(`開始讀經計劃：${plan.title}\n\n`))
      const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' })
      const startDate = await readLine('開始日期 (YYYY-MM-DD)：', today)
      hideCursor()

      if (!startDate) continue

      clearScreen()
      process.stdout.write(chalk.dim('建立計劃...\n'))
      try {
        await startUserPlan(plan.id, startDate)
        process.stdout.write(chalk.green(`✓ 已開始「${plan.title}」\n`))
        process.stdout.write(chalk.dim('按任意鍵返回...\n'))
        await waitForKey()
      } catch (err) {
        process.stdout.write(chalk.red(`\n錯誤：${err instanceof NetworkError ? err.message : '建立失敗'}\n`))
        process.stdout.write(chalk.dim('按任意鍵返回...\n'))
        await waitForKey()
      }
    } else {
      const up = action.plan
      let needsFetch = true
      let todayData: Awaited<ReturnType<typeof fetchTodayReading>> | undefined

      planLoop: while (true) {
        if (needsFetch) {
          clearScreen()
          process.stdout.write(chalk.dim('載入今日進度...\n'))
          try {
            todayData = await fetchTodayReading(up.id)
            needsFetch = false
          } catch (err) {
            process.stdout.write(chalk.red(`\n錯誤：${err instanceof NetworkError ? err.message : '載入失敗'}\n`))
            process.stdout.write(chalk.dim('按任意鍵返回...\n'))
            await waitForKey()
            break
          }
        }

        const result: TodayReadingResult = await showTodayReading(todayData!)

        if (result.type === 'back') break

        if (result.type === 'complete') {
          await doMarkComplete(up.id, todayData!.current_day)
          needsFetch = true
          continue
        }

        // result.type === 'read' — 跳到對應章節閱讀
        clearScreen()
        process.stdout.write(chalk.dim('載入章節...\n'))

        let chapterData
        try {
          const res = await fetchChapter(result.bookId, result.chapter, version)
          chapterData = res.chapter
        } catch (err) {
          process.stdout.write(chalk.red(`\n錯誤：${err instanceof NetworkError ? err.message : '無法載入章節'}\n`))
          process.stdout.write(chalk.dim('按任意鍵返回...\n'))
          await waitForKey()
          continue planLoop
        }

        let chAnnotations: Annotation[] = []
        try {
          const res = await fetchAnnotations(result.bookId, result.chapter)
          chAnnotations = res.annotations
        } catch { /* best effort */ }

        const canComplete = !todayData!.completed_days.includes(todayData!.current_day)
          && todayData!.current_day <= todayData!.total_days

        // 章節閱讀迴圈
        while (true) {
          const chAction = await showChapter(chapterData, chAnnotations, { showComplete: canComplete, version })

          if (!chAction) break // 返回今日讀經

          if (chAction.type === 'complete') {
            await doMarkComplete(up.id, todayData!.current_day)
            needsFetch = true
            break
          }

          // chAction.type === 'annotate'
          clearScreen()
          showCursor()
          process.stdout.write(chalk.bold(`新增節次註記 — ${chapterData.book_name} ${result.chapter}:${chAction.verse}\n\n`))
          const note = await readLine('內容 (最多 1000 字)：')
          hideCursor()

          if (!note || note.trim() === '') continue
          if (note.length > 1000) {
            clearScreen()
            process.stdout.write(chalk.red('內容不能超過 1000 字\n'))
            process.stdout.write(chalk.dim('按任意鍵返回...\n'))
            await waitForKey()
            continue
          }

          clearScreen()
          process.stdout.write(chalk.dim('儲存中...\n'))
          try {
            await createAnnotation({ book_id: result.bookId, chapter: result.chapter, verse: chAction.verse, note: note.trim() })
            const res = await fetchAnnotations(result.bookId, result.chapter)
            chAnnotations = res.annotations
            process.stdout.write(chalk.green('✓ 註記已儲存\n'))
            process.stdout.write(chalk.dim('按任意鍵返回...\n'))
            await waitForKey()
          } catch (err) {
            if (err instanceof AuthError) {
              process.stdout.write(chalk.yellow('請先登入才能新增註記\n'))
            } else {
              process.stdout.write(chalk.red(`\n錯誤：${err instanceof NetworkError ? err.message : '無法儲存'}\n`))
            }
            process.stdout.write(chalk.dim('按任意鍵返回...\n'))
            await waitForKey()
          }
        }
      }
    }
  }
}

async function runAnnotations(): Promise<void> {
  if (!await ensureAuth('讀經計劃和節次註記需要帳號（共用帳號登入）')) return

  while (true) {
    clearScreen()
    process.stdout.write(chalk.dim('載入節次註記...\n'))

    let annotations: Annotation[]
    try {
      const res = await fetchAnnotations()
      annotations = res.annotations
    } catch (err) {
      process.stdout.write(chalk.red(`\n錯誤：${err instanceof NetworkError ? err.message : '載入失敗'}\n`))
      process.stdout.write(chalk.dim('按任意鍵返回...\n'))
      await waitForKey()
      return
    }

    const action = await showAnnotationList(annotations)
    if (!action) return

    if (action.type === 'delete') {
      clearScreen()
      process.stdout.write(chalk.dim('刪除中...\n'))
      try {
        await deleteAnnotation(action.id)
        process.stdout.write(chalk.green('✓ 已刪除\n'))
        process.stdout.write(chalk.dim('按任意鍵返回...\n'))
        await waitForKey()
      } catch (err) {
        process.stdout.write(chalk.red(`\n錯誤：${err instanceof NetworkError ? err.message : '刪除失敗'}\n`))
        process.stdout.write(chalk.dim('按任意鍵返回...\n'))
        await waitForKey()
      }
    }
  }
}

const VERSION_LABELS: Record<BibleVersion, string> = { cuv: '和合本', kjv: 'KJV', esv: 'ESV' }
const MENU_ITEMS = ['瀏覽書卷', '搜尋節次', '讀經計劃', '節次註記', '切換版本', '回上層'] as const
const TOTAL = MENU_ITEMS.length

export async function runBible(): Promise<void> {
  let selected = 0
  let currentVersion: BibleVersion = 'cuv'

  const render = () => {
    clearScreen()
    hideCursor()
    process.stdout.write(chalk.bold('聖經閱讀\n\n'))
    MENU_ITEMS.forEach((label, i) => {
      if (i === TOTAL - 1) process.stdout.write(`    ──────────\n`)
      const suffix = i === 4 ? chalk.dim(` [${VERSION_LABELS[currentVersion]}]`) : ''
      process.stdout.write(i === selected ? chalk.cyan(`  ▶ ${label}`) + suffix + '\n' : `    ${label}${suffix}\n`)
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
      showCursor()
      if (selected === 0) await runBrowse(currentVersion)
      else if (selected === 1) await runSearch(currentVersion)
      else if (selected === 2) await runPlans(currentVersion)
      else if (selected === 3) await runAnnotations()
      else if (selected === 4) {
        const v = await showVersionSelect(currentVersion)
        if (v) currentVersion = v
      } else break
      hideCursor()
    }
  }
}
