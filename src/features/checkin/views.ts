import chalk from 'chalk'
import { clearScreen, hideCursor, registerRender } from '../../lib/screen.js'
import { waitForKey } from '../../lib/input.js'
import type {
  Program, Strategy, StrategyType, StrategyBody,
  SubmitLogResponse, TodayResponse, TodayStrategyProgress,
  WeekResponse, WeekStrategyProgress,
} from './client.js'

export async function readLine(prompt: string, defaultValue?: string): Promise<string | null> {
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

function listPageSize(overhead: number): number {
  return Math.max(3, (process.stdout.rows ?? 24) - overhead)
}

const TYPE_LABELS: Record<StrategyType, string> = {
  binary: '單次完成',
  accumulative: '累積數量',
}

function progressBar(percent: number, width = 10): string {
  const p = Math.max(0, Math.min(100, percent))
  const filled = Math.round((p / 100) * width)
  return '█'.repeat(filled) + '░'.repeat(width - filled)
}

export function formatProgramLine(program: Program): string {
  const weekStr = program.is_ended
    ? chalk.yellow('已結束')
    : `第 ${program.current_week}/${program.total_weeks} 週`
  return `${weekStr}  ${chalk.dim(`${program.start_date} ~ ${program.end_date}`)}`
}

// ─── Today / Week progress views ──────────────────────────────────────────────

function formatTodayLine(s: TodayStrategyProgress): string {
  if (s.is_scheduled_today === false) {
    return chalk.dim(`─ ${s.name}（今日非排程日）`)
  }

  const parts: string[] = []
  if (s.today_total !== undefined && s.expected !== undefined) {
    parts.push(`${s.today_total}/${s.expected}${s.unit ? ` ${s.unit}` : ''}`)
  }
  if (s.percent !== undefined) {
    parts.push(`[${progressBar(s.percent)}] ${s.percent}%`)
  }

  const isDone = s.percent !== undefined && s.percent >= 100
  const mark = isDone ? chalk.green('✓') : chalk.dim('·')
  const weekly = s.weekly
    ? chalk.dim(`  本週 ${s.weekly.completed_days}/${s.weekly.target_count} 天`)
    : ''
  const progress = parts.length > 0 ? `  ${parts.join('  ')}` : ''
  return `${mark} ${s.name}${progress}${weekly}`
}

export async function showTodayView(res: TodayResponse, program: Program): Promise<void> {
  const render = (): void => {
    clearScreen()
    hideCursor()
    process.stdout.write(chalk.bold('12 週打卡 — 今日進度\n'))
    process.stdout.write(`${formatProgramLine(program)}${res.date ? chalk.dim(`  ${res.date}`) : ''}\n\n`)

    if (res.strategies.length === 0) {
      process.stdout.write(chalk.dim('  今日沒有排程中的策略\n'))
    } else {
      res.strategies.forEach((s) => process.stdout.write(`  ${formatTodayLine(s)}\n`))
    }

    process.stdout.write(chalk.dim('\n按任意鍵返回\n'))
  }
  registerRender(render)
  render()
  await waitForKey()
}

function formatWeekLine(s: WeekStrategyProgress): string {
  const parts: string[] = []
  if (s.expected_days !== undefined && s.completed_days !== undefined) {
    parts.push(`${s.completed_days}/${s.expected_days} 天`)
  } else if (s.expected !== undefined) {
    const actual = s.effective ?? s.actual
    parts.push(`${actual !== undefined ? `${actual}/` : ''}${s.expected}${s.unit ? ` ${s.unit}` : ''}`)
  }
  if (s.percent !== undefined) {
    parts.push(`[${progressBar(s.percent)}] ${s.percent}%`)
  }

  const isDone = s.percent !== undefined && s.percent >= 100
  const mark = isDone ? chalk.green('✓') : chalk.dim('·')
  const progress = parts.length > 0 ? `  ${parts.join('  ')}` : ''
  return `${mark} ${s.name}${progress}`
}

export async function showWeekView(res: WeekResponse, program: Program): Promise<void> {
  const render = (): void => {
    clearScreen()
    hideCursor()
    process.stdout.write(chalk.bold('12 週打卡 — 本週進度\n'))
    const range = res.start_date && res.end_date ? chalk.dim(`  ${res.start_date} ~ ${res.end_date}`) : ''
    process.stdout.write(`${formatProgramLine(program)}${range}\n\n`)

    if (res.strategies.length === 0) {
      process.stdout.write(chalk.dim('  本週沒有生效中的策略\n'))
    } else {
      res.strategies.forEach((s) => process.stdout.write(`  ${formatWeekLine(s)}\n`))
    }

    process.stdout.write(chalk.dim('\n按任意鍵返回\n'))
  }
  registerRender(render)
  render()
  await waitForKey()
}

// ─── Strategy list / picker ───────────────────────────────────────────────────

function formatStrategyLine(s: Strategy): string {
  const type = chalk.dim(TYPE_LABELS[s.type] ?? s.type)
  const target = chalk.dim(`目標 ${s.target} ${s.unit}`)
  return `${s.name}  ${type}  ${target}  ${chalk.dim(s.schedule_label)}`
}

export type StrategyListResult =
  | { action: 'select'; index: number }
  | { action: 'new' }
  | { action: 'back' }

export async function showStrategyList(strategies: Strategy[]): Promise<StrategyListResult> {
  // overhead: header 2 + separator 1 + 新增 1 + 返回 1 + hint 2 = 7
  const OVERHEAD = 7
  const TOTAL = strategies.length + 2
  let selected = 0
  let viewOffset = 0

  const adjustView = (): void => {
    const PAGE = listPageSize(OVERHEAD)
    if (selected < strategies.length) {
      if (selected < viewOffset) viewOffset = selected
      else if (selected >= viewOffset + PAGE) viewOffset = selected - PAGE + 1
      viewOffset = Math.max(0, Math.min(viewOffset, Math.max(0, strategies.length - PAGE)))
    }
  }

  const render = (): void => {
    const PAGE = listPageSize(OVERHEAD)
    clearScreen()
    hideCursor()
    process.stdout.write(chalk.bold('12 週打卡 — 策略管理\n\n'))
    if (strategies.length === 0) {
      process.stdout.write(chalk.dim('    尚無策略\n'))
    } else {
      strategies.slice(viewOffset, viewOffset + PAGE).forEach((s, vi) => {
        const i = viewOffset + vi
        process.stdout.write(i === selected ? chalk.cyan(`  ▶ ${formatStrategyLine(s)}\n`) : `    ${formatStrategyLine(s)}\n`)
      })
    }
    process.stdout.write(`    ──────────\n`)
    process.stdout.write(strategies.length === selected ? chalk.cyan(`  ▶ [+ 新增策略]\n`) : `    [+ 新增策略]\n`)
    process.stdout.write(strategies.length + 1 === selected ? chalk.cyan(`  ▶ 返回\n`) : `    返回\n`)
    const counter = strategies.length > 0 && selected < strategies.length ? chalk.dim(`  (${selected + 1}/${strategies.length})`) : ''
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
      if (selected < strategies.length) return { action: 'select', index: selected }
      if (selected === strategies.length) return { action: 'new' }
      return { action: 'back' }
    }
  }
}

/** Plain strategy picker used by the check-in flow. Returns index or null. */
export async function showStrategyPicker(strategies: Strategy[]): Promise<number | null> {
  // overhead: header 2 + separator 1 + 取消 1 + hint 2 = 6
  const OVERHEAD = 6
  const TOTAL = strategies.length + 1
  let selected = 0
  let viewOffset = 0

  const adjustView = (): void => {
    const PAGE = listPageSize(OVERHEAD)
    if (selected < strategies.length) {
      if (selected < viewOffset) viewOffset = selected
      else if (selected >= viewOffset + PAGE) viewOffset = selected - PAGE + 1
      viewOffset = Math.max(0, Math.min(viewOffset, Math.max(0, strategies.length - PAGE)))
    }
  }

  const render = (): void => {
    const PAGE = listPageSize(OVERHEAD)
    clearScreen()
    hideCursor()
    process.stdout.write(chalk.bold('12 週打卡 — 選擇要打卡的策略\n\n'))
    strategies.slice(viewOffset, viewOffset + PAGE).forEach((s, vi) => {
      const i = viewOffset + vi
      process.stdout.write(i === selected ? chalk.cyan(`  ▶ ${formatStrategyLine(s)}\n`) : `    ${formatStrategyLine(s)}\n`)
    })
    process.stdout.write(`    ──────────\n`)
    process.stdout.write(strategies.length === selected ? chalk.cyan(`  ▶ 取消\n`) : `    取消\n`)
    const counter = selected < strategies.length ? chalk.dim(`  (${selected + 1}/${strategies.length})`) : ''
    process.stdout.write(chalk.dim('\n↑↓ 移動  Enter 選擇  q 取消') + counter + '\n')
  }
  registerRender(render)

  while (true) {
    render()
    const key = await waitForKey()
    if (key === 'up') { selected = (selected - 1 + TOTAL) % TOTAL; adjustView() }
    else if (key === 'down') { selected = (selected + 1) % TOTAL; adjustView() }
    else if (key === 'q' || key === 'ctrl+c') return null
    else if (key === 'enter') return selected < strategies.length ? selected : null
  }
}

export type StrategyMenuAction = 'checkin' | 'edit' | 'delete' | 'back'

export async function showStrategyMenu(strategy: Strategy): Promise<StrategyMenuAction> {
  type MenuItem = { label: string; action: StrategyMenuAction; sep?: boolean }
  const items: MenuItem[] = [
    { label: '打卡', action: 'checkin' },
    { label: '編輯', action: 'edit' },
    { label: '刪除', action: 'delete', sep: true },
    { label: '返回', action: 'back' },
  ]
  const TOTAL = items.length
  let selected = 0

  const render = (): void => {
    clearScreen()
    hideCursor()
    process.stdout.write(chalk.bold(`${strategy.name}\n`))
    process.stdout.write(`${TYPE_LABELS[strategy.type] ?? strategy.type}  目標 ${strategy.target} ${strategy.unit}\n`)
    process.stdout.write(chalk.dim(`${strategy.schedule_label}\n\n`))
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

// ─── Check-in (submit log) ────────────────────────────────────────────────────

export interface LogFormData {
  amount?: number
  note?: string
}

export async function showLogForm(strategy: Strategy): Promise<LogFormData | null> {
  clearScreen()
  process.stdout.write(chalk.bold(`打卡 — ${strategy.name}\n`))
  process.stdout.write(chalk.dim(`${TYPE_LABELS[strategy.type] ?? strategy.type}  目標 ${strategy.target} ${strategy.unit}  ${strategy.schedule_label}\n\n`))
  process.stdout.write(chalk.dim('每個步驟按 Ctrl+C 取消\n\n'))

  let amount: number | undefined
  if (strategy.type === 'accumulative') {
    while (true) {
      const input = await readLine(`數量（${strategy.unit}）：`)
      if (input === null) return null
      const n = Number(input)
      if (Number.isFinite(n) && n > 0) { amount = n; break }
      process.stdout.write(chalk.red('請輸入大於 0 的數字\n'))
    }
  }

  const note = await readLine('備註（50 字內，可空白）：')
  if (note === null) return null
  if (note.length > 50) {
    process.stdout.write(chalk.red('備註超過 50 字，將截斷送出\n'))
  }

  return {
    ...(amount !== undefined ? { amount } : {}),
    ...(note.trim() !== '' ? { note: note.trim().slice(0, 50) } : {}),
  }
}

export async function showLogResult(res: SubmitLogResponse, strategy: Strategy): Promise<void> {
  const render = (): void => {
    clearScreen()
    hideCursor()
    process.stdout.write(chalk.green(`✓ 打卡成功 — ${strategy.name}\n\n`))
    process.stdout.write(`  今日進度：${res.today_total}/${res.expected} ${strategy.unit}  [${progressBar(res.percent)}] ${res.percent}%\n`)
    if (res.weekly) {
      process.stdout.write(`  本週：${res.weekly.completed_days}/${res.weekly.target_count} 天\n`)
    }
    if (!res.is_scheduled_today) {
      process.stdout.write(chalk.yellow('  （今日非排程日，仍已記錄）\n'))
    }
    if (res.log.note) {
      process.stdout.write(chalk.dim(`  備註：${res.log.note}\n`))
    }
    process.stdout.write(chalk.dim('\n已同步公告到 Discord 打卡頻道\n'))
    process.stdout.write(chalk.dim('按任意鍵返回\n'))
  }
  registerRender(render)
  render()
  await waitForKey()
}

// ─── Strategy form ────────────────────────────────────────────────────────────

interface SelectItem<T extends string> {
  value: T
  label: string
}

async function selectOption<T extends string>(title: string, options: SelectItem<T>[], defaultValue?: T): Promise<T | null> {
  let selected = defaultValue !== undefined ? options.findIndex((o) => o.value === defaultValue) : 0
  if (selected === -1) selected = 0
  const TOTAL = options.length

  const render = (): void => {
    clearScreen()
    hideCursor()
    process.stdout.write(chalk.bold(`${title}\n\n`))
    options.forEach((opt, i) => {
      process.stdout.write(i === selected ? chalk.cyan(`  ▶ ${opt.label}\n`) : `    ${opt.label}\n`)
    })
    process.stdout.write(chalk.dim('\n↑↓ 移動  Enter 選擇  q 取消\n'))
  }
  registerRender(render)

  while (true) {
    render()
    const key = await waitForKey()
    if (key === 'up') selected = (selected - 1 + TOTAL) % TOTAL
    else if (key === 'down') selected = (selected + 1) % TOTAL
    else if (key === 'q' || key === 'ctrl+c') return null
    else if (key === 'enter') return options[selected].value
  }
}

const WEEKDAY_OPTIONS = [
  { key: 'mon', label: '週一' },
  { key: 'tue', label: '週二' },
  { key: 'wed', label: '週三' },
  { key: 'thu', label: '週四' },
  { key: 'fri', label: '週五' },
  { key: 'sat', label: '週六' },
  { key: 'sun', label: '週日' },
] as const

async function selectWeekdays(): Promise<string | null> {
  const checked = new Set<number>()
  const TOTAL = WEEKDAY_OPTIONS.length + 1
  let cursor = 0

  const render = (): void => {
    clearScreen()
    hideCursor()
    process.stdout.write(chalk.bold('選擇星期（至少一天）\n\n'))
    WEEKDAY_OPTIONS.forEach((d, i) => {
      const check = checked.has(i) ? chalk.green('[✓]') : '[ ]'
      process.stdout.write(i === cursor ? chalk.cyan(`  ▶ ${check} ${d.label}\n`) : `    ${check} ${d.label}\n`)
    })
    process.stdout.write(`    ──────────\n`)
    process.stdout.write(cursor === WEEKDAY_OPTIONS.length ? chalk.cyan(`  ▶ 確認\n`) : `    確認\n`)
    process.stdout.write(chalk.dim('\n↑↓ 移動  Space 勾選  Enter 確認  q 取消\n'))
  }
  registerRender(render)

  while (true) {
    render()
    const key = await waitForKey()
    if (key === 'q' || key === 'ctrl+c') return null
    else if (key === 'up') cursor = (cursor - 1 + TOTAL) % TOTAL
    else if (key === 'down') cursor = (cursor + 1) % TOTAL
    else if (key === 'space' && cursor < WEEKDAY_OPTIONS.length) {
      if (checked.has(cursor)) checked.delete(cursor)
      else checked.add(cursor)
    } else if (key === 'enter' && cursor === WEEKDAY_OPTIONS.length) {
      if (checked.size === 0) continue
      return WEEKDAY_OPTIONS.filter((_, i) => checked.has(i)).map((d) => d.key).join(',')
    }
  }
}

type DaysOption = 'weekly' | 'daily' | 'weekdays' | 'weekends' | 'custom'

const DAYS_OPTIONS: SelectItem<DaysOption>[] = [
  { value: 'weekly', label: '每週次數制（不限星期）' },
  { value: 'daily', label: '每天' },
  { value: 'weekdays', label: '平日（週一到週五）' },
  { value: 'weekends', label: '週末' },
  { value: 'custom', label: '自訂星期' },
]

export async function showStrategyForm(existing?: Strategy): Promise<StrategyBody | null> {
  const isEdit = existing !== undefined

  clearScreen()
  process.stdout.write(chalk.bold(`${isEdit ? '編輯' : '新增'}策略\n\n`))
  process.stdout.write(chalk.dim('每個步驟按 Ctrl+C 取消\n\n'))

  const name = await readLine('名稱：', existing?.name)
  if (name === null || name.trim() === '') return null

  const type = await selectOption<StrategyType>('策略類型', [
    { value: 'binary', label: '單次完成（例如：運動、讀書）' },
    { value: 'accumulative', label: '累積數量（例如：喝水 2000cc）' },
  ], existing?.type ?? 'binary')
  if (type === null) return null

  clearScreen()
  process.stdout.write(chalk.bold(`${isEdit ? '編輯' : '新增'}策略 — ${name.trim()}\n\n`))

  let target: number
  while (true) {
    const input = await readLine(
      type === 'accumulative' ? '單日目標量（> 0）：' : '目標值（> 0）：',
      existing !== undefined ? String(existing.target) : '1',
    )
    if (input === null) return null
    const n = Number(input)
    if (Number.isFinite(n) && n > 0) { target = n; break }
    process.stdout.write(chalk.red('請輸入大於 0 的數字\n'))
  }

  const unit = await readLine('單位（次／分鐘／cc…）：', existing?.unit ?? '次')
  if (unit === null || unit.trim() === '') return null

  const daysChoice = await selectOption<DaysOption>(
    '排程方式',
    DAYS_OPTIONS,
    existing?.weekly_target_count != null ? 'weekly' : undefined,
  )
  if (daysChoice === null) return null

  let days: string
  let perWeek: number | undefined
  if (daysChoice === 'weekly') {
    days = 'weekly'
    clearScreen()
    process.stdout.write(chalk.bold('每週次數\n\n'))
    while (true) {
      const input = await readLine('每週幾次（1–7）：', existing?.weekly_target_count != null ? String(existing.weekly_target_count) : undefined)
      if (input === null) return null
      const n = Number(input)
      if (Number.isInteger(n) && n >= 1 && n <= 7) { perWeek = n; break }
      process.stdout.write(chalk.red('請輸入 1 到 7 的整數\n'))
    }
  } else if (daysChoice === 'custom') {
    const picked = await selectWeekdays()
    if (picked === null) return null
    days = picked
  } else {
    days = daysChoice
  }

  clearScreen()
  process.stdout.write(chalk.bold('生效週次\n\n'))
  process.stdout.write(chalk.dim('all＝全部；odd＝單數週；even＝雙數週；或範圍如 1-4,7-9\n\n'))
  const weeks = await readLine('生效週次：', existing?.weeks ?? 'all')
  if (weeks === null) return null

  return {
    name: name.trim(),
    type,
    target,
    unit: unit.trim(),
    days,
    ...(perWeek !== undefined ? { per_week: perWeek } : {}),
    weeks: weeks.trim() !== '' ? weeks.trim() : 'all',
  }
}
