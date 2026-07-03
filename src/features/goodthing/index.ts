import chalk from 'chalk'
import { clearScreen, hideCursor, showCursor, registerRender } from '../../lib/screen.js'
import { waitForKey } from '../../lib/input.js'
import { NetworkError } from '../../lib/api.js'
import { ensureAuth, logout, type AuthUser } from '../../lib/auth.js'
import { fetchProfile, fetchEntries, createEntry } from './client.js'
import { showProfile, showPublicEntries, showAddEntry } from './views.js'

export async function runGoodthing(): Promise<void> {
  clearScreen()
  hideCursor()
  process.stdout.write(chalk.dim('確認登入狀態...\n'))

  const user: AuthUser | null = await ensureAuth('小小好事使用共用帳號登入')
  if (!user) return

  const menuItems = ['瀏覽今日好事', '新增好事', '我的紀錄', '登出', '回上層']
  const TOTAL = menuItems.length
  let selected = 0

  const render = () => {
    clearScreen()
    process.stdout.write(chalk.bold(`小小好事  ${chalk.dim(`@${user.nickname}`)}\n\n`))
    menuItems.forEach((label, i) => {
      if (i === 3) process.stdout.write(`    ──────────\n`)
      process.stdout.write(i === selected ? chalk.cyan(`  ▶ ${label}\n`) : `    ${label}\n`)
    })
    process.stdout.write(chalk.dim('\n↑↓ 移動  Enter 選擇  q 回上層\n'))
  }
  registerRender(render)

  while (true) {
    render()
    const key = await waitForKey()

    if (key === 'up') { selected = (selected - 1 + TOTAL) % TOTAL }
    else if (key === 'down') { selected = (selected + 1) % TOTAL }
    else if (key === 'q' || key === 'ctrl+c') break
    else if (key === 'enter') {
      showCursor()
      try {
        if (selected === 0) {
          clearScreen()
          process.stdout.write(chalk.dim('載入好事...\n'))
          const res = await fetchEntries()
          await showPublicEntries(res.entries)
        } else if (selected === 1) {
          const form = await showAddEntry()
          if (form) {
            clearScreen()
            process.stdout.write(chalk.dim('送出中...\n'))
            await createEntry(form)
            process.stdout.write(chalk.green('✓ 好事已記錄！\n'))
            process.stdout.write(chalk.dim('按任意鍵返回...\n'))
            await waitForKey()
          }
        } else if (selected === 2) {
          clearScreen()
          process.stdout.write(chalk.dim('載入紀錄...\n'))
          const res = await fetchProfile()
          await showProfile(res)
        } else if (selected === 3) {
          clearScreen()
          process.stdout.write(chalk.dim('登出中...\n'))
          await logout()
          process.stdout.write(chalk.green('✓ 已登出\n'))
          process.stdout.write(chalk.dim('按任意鍵返回...\n'))
          await waitForKey()
          break
        } else if (selected === 4) {
          break
        }
      } catch (err) {
        if (err instanceof NetworkError) {
          process.stdout.write(chalk.red(`\n錯誤：${err.message}\n`))
          process.stdout.write(chalk.dim('按任意鍵返回...\n'))
          await waitForKey()
        }
      }
      hideCursor()
    }
  }
}
