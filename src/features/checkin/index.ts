import chalk from 'chalk'
import { clearScreen, hideCursor, showCursor, registerRender } from '../../lib/screen.js'
import { waitForKey } from '../../lib/input.js'
import { AuthError } from '../../lib/api.js'
import { ensureAuth } from '../../lib/auth.js'
import {
  fetchProgram, fetchStrategies, createStrategy, updateStrategy, deleteStrategy,
  submitLog, fetchToday, fetchWeek, apiErrorMessage,
  type Program, type Strategy,
} from './client.js'
import {
  formatProgramLine,
  showTodayView, showWeekView,
  showStrategyList, showStrategyPicker, showStrategyMenu, showStrategyForm,
  showLogForm, showLogResult,
} from './views.js'

async function showError(err: unknown): Promise<void> {
  const msg = err instanceof AuthError ? '登入已過期，請重新進入選單登入' : apiErrorMessage(err)
  process.stdout.write(chalk.red(`\n錯誤：${msg}\n`))
  process.stdout.write(chalk.dim('按任意鍵返回...\n'))
  await waitForKey()
}

// ─── Check-in flow ────────────────────────────────────────────────────────────

async function runSubmitFlow(strategy: Strategy): Promise<void> {
  showCursor()
  const form = await showLogForm(strategy)
  hideCursor()
  if (!form) return

  clearScreen()
  process.stdout.write(chalk.dim('打卡中...\n'))
  try {
    const res = await submitLog(strategy.id, form)
    await showLogResult(res, strategy)
  } catch (err) {
    await showError(err)
  }
}

async function runCheckinSubmit(): Promise<void> {
  clearScreen()
  process.stdout.write(chalk.dim('載入策略...\n'))

  let strategies: Strategy[]
  try {
    const res = await fetchStrategies()
    strategies = res.strategies
  } catch (err) {
    await showError(err)
    return
  }

  if (strategies.length === 0) {
    process.stdout.write(chalk.dim('尚無策略，請先到「策略管理」新增\n'))
    process.stdout.write(chalk.dim('按任意鍵返回...\n'))
    await waitForKey()
    return
  }

  const index = await showStrategyPicker(strategies)
  if (index === null) return

  await runSubmitFlow(strategies[index])
}

// ─── Progress views ───────────────────────────────────────────────────────────

async function runToday(program: Program): Promise<void> {
  clearScreen()
  process.stdout.write(chalk.dim('載入今日進度...\n'))
  try {
    const res = await fetchToday()
    await showTodayView(res, program)
  } catch (err) {
    await showError(err)
  }
}

async function runWeek(program: Program): Promise<void> {
  clearScreen()
  process.stdout.write(chalk.dim('載入本週進度...\n'))
  try {
    const res = await fetchWeek()
    await showWeekView(res, program)
  } catch (err) {
    await showError(err)
  }
}

// ─── Strategy management ──────────────────────────────────────────────────────

async function runStrategies(): Promise<void> {
  while (true) {
    clearScreen()
    process.stdout.write(chalk.dim('載入策略...\n'))

    let strategies: Strategy[]
    try {
      const res = await fetchStrategies()
      strategies = res.strategies
    } catch (err) {
      await showError(err)
      return
    }

    const listResult = await showStrategyList(strategies)
    if (listResult.action === 'back') return

    if (listResult.action === 'new') {
      showCursor()
      const form = await showStrategyForm()
      hideCursor()
      if (!form) continue

      clearScreen()
      process.stdout.write(chalk.dim('建立中...\n'))
      try {
        await createStrategy(form)
        process.stdout.write(chalk.green('✓ 策略已建立\n'))
        process.stdout.write(chalk.dim('按任意鍵返回...\n'))
        await waitForKey()
      } catch (err) {
        await showError(err)
      }
      continue
    }

    // action === 'select'
    let strategy = strategies[listResult.index]

    strategyLoop: while (true) {
      const menuAction = await showStrategyMenu(strategy)

      if (menuAction === 'back') break

      if (menuAction === 'checkin') {
        await runSubmitFlow(strategy)
      } else if (menuAction === 'edit') {
        showCursor()
        const form = await showStrategyForm(strategy)
        hideCursor()
        if (!form) continue

        clearScreen()
        process.stdout.write(chalk.dim('更新中...\n'))
        try {
          const res = await updateStrategy(strategy.id, form)
          strategy = res.strategy
          process.stdout.write(chalk.green('✓ 已更新\n'))
          process.stdout.write(chalk.dim('按任意鍵返回...\n'))
          await waitForKey()
        } catch (err) {
          await showError(err)
        }
      } else if (menuAction === 'delete') {
        clearScreen()
        process.stdout.write(chalk.yellow(`確認刪除「${strategy.name}」？（含所有打卡紀錄）\nEnter 確認，其他鍵取消\n`))
        const confirm = await waitForKey()
        if (confirm === 'enter') {
          clearScreen()
          process.stdout.write(chalk.dim('刪除中...\n'))
          try {
            await deleteStrategy(strategy.id)
            process.stdout.write(chalk.green('✓ 已刪除\n'))
            process.stdout.write(chalk.dim('按任意鍵返回...\n'))
            await waitForKey()
            break strategyLoop
          } catch (err) {
            await showError(err)
          }
        }
      }
    }
  }
}

// ─── Main ─────────────────────────────────────────────────────────────────────

const MENU_ITEMS = ['打卡', '今日進度', '本週進度', '策略管理', '回上層'] as const
const TOTAL = MENU_ITEMS.length

export async function runCheckin(): Promise<void> {
  clearScreen()
  hideCursor()
  process.stdout.write(chalk.dim('確認登入狀態...\n'))

  if (!await ensureAuth('12 週打卡使用共用帳號登入')) return

  clearScreen()
  process.stdout.write(chalk.dim('載入計畫資訊...\n'))

  let program: Program
  try {
    const res = await fetchProgram()
    program = res.program
  } catch (err) {
    await showError(err)
    return
  }

  let selected = 0

  const render = (): void => {
    clearScreen()
    hideCursor()
    process.stdout.write(chalk.bold('12 週打卡\n'))
    process.stdout.write(`${formatProgramLine(program)}  ${chalk.dim(`策略 ${program.strategy_count} 個`)}\n\n`)
    MENU_ITEMS.forEach((label, i) => {
      if (i === TOTAL - 1) process.stdout.write(`    ──────────\n`)
      process.stdout.write(i === selected ? chalk.cyan(`  ▶ ${label}\n`) : `    ${label}\n`)
    })
    process.stdout.write(chalk.dim('\n↑↓ 移動  Enter 選擇  q 返回\n'))
  }
  registerRender(render)

  while (true) {
    render()
    const key = await waitForKey()

    if (key === 'q' || key === 'ctrl+c') break
    else if (key === 'up') selected = (selected - 1 + TOTAL) % TOTAL
    else if (key === 'down') selected = (selected + 1) % TOTAL
    else if (key === 'enter') {
      showCursor()
      if (selected === 0) await runCheckinSubmit()
      else if (selected === 1) await runToday(program)
      else if (selected === 2) await runWeek(program)
      else if (selected === 3) await runStrategies()
      else break
      hideCursor()

      // refresh program info (strategy count / current week may change)
      try {
        const res = await fetchProgram()
        program = res.program
      } catch { /* keep previous info */ }
    }
  }
}
