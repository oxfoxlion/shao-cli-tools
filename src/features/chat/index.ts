import chalk from 'chalk'
import { clearScreen, hideCursor, showCursor, registerRender } from '../../lib/screen.js'
import { waitForKey } from '../../lib/input.js'
import { NetworkError } from '../../lib/api.js'
import { ensureAuth } from '../../lib/auth.js'
import {
  fetchSessions, createSession, sendMessage, fetchMessages, deleteSession,
  type ChatSession, type ChatMessage,
} from './client.js'
import { readLine, showSessionList, renderChatScreen, showFullHistory, promptChatMessage } from './views.js'

async function showError(err: unknown): Promise<void> {
  const msg = err instanceof NetworkError ? err.message : '發生未知錯誤'
  process.stdout.write(chalk.red(`\n錯誤：${msg}\n`))
  process.stdout.write(chalk.dim('按任意鍵返回...\n'))
  await waitForKey()
}

async function runChatSession(name: string): Promise<void> {
  let messages: ChatMessage[] = []
  try {
    const res = await fetchMessages(name, 30)
    messages = res.messages
  } catch {
    // best effort — start with an empty transcript if history can't be loaded
  }

  showCursor()

  while (true) {
    const result = await promptChatMessage(name, messages)
    if (result.type === 'cancel') return

    const trimmed = result.text
    if (trimmed === '') continue

    if (trimmed === '/history') {
      hideCursor()
      clearScreen()
      process.stdout.write(chalk.dim('載入完整紀錄...\n'))
      try {
        const res = await fetchMessages(name, 100)
        await showFullHistory(name, res.messages)
      } catch (err) {
        await showError(err)
      }
      showCursor()
      continue
    }

    if (trimmed === '/clear') {
      hideCursor()
      clearScreen()
      process.stdout.write(chalk.yellow(`確認清除「${name}」的所有對話紀錄？Enter 確認，其他鍵取消\n`))
      const confirm = await waitForKey()
      if (confirm === 'enter') {
        clearScreen()
        process.stdout.write(chalk.dim('清除中...\n'))
        try {
          await deleteSession(name)
          process.stdout.write(chalk.green('✓ 已清除\n'))
          process.stdout.write(chalk.dim('按任意鍵返回...\n'))
          await waitForKey()
        } catch (err) {
          await showError(err)
        }
        return
      }
      showCursor()
      continue
    }

    messages.push({ role: 'user', content: trimmed, created_at: new Date().toISOString() })
    registerRender(() => renderChatScreen(name, messages, { statusText: 'AI 思考中...' }))
    renderChatScreen(name, messages, { statusText: 'AI 思考中...' })
    try {
      const res = await sendMessage(name, trimmed)
      messages.push({ role: 'assistant', content: res.reply, created_at: new Date().toISOString() })
    } catch (err) {
      messages.pop()
      await showError(err)
    }
  }
}

export async function runChat(): Promise<void> {
  clearScreen()
  hideCursor()
  process.stdout.write(chalk.dim('確認登入狀態...\n'))

  if (!await ensureAuth('AI 對話需要登入（共用帳號登入）')) return

  while (true) {
    clearScreen()
    hideCursor()
    process.stdout.write(chalk.dim('載入對話列表...\n'))

    let sessions: ChatSession[]
    try {
      const res = await fetchSessions()
      sessions = res.sessions
    } catch (err) {
      await showError(err)
      return
    }

    const result = await showSessionList(sessions)
    if (result.action === 'back') return

    if (result.action === 'new') {
      showCursor()
      clearScreen()
      process.stdout.write(chalk.bold('新對話\n\n'))
      const name = await readLine('對話名稱：')
      if (name === null || name.trim() === '') continue

      clearScreen()
      process.stdout.write(chalk.dim('建立中...\n'))
      try {
        await createSession(name.trim())
      } catch (err) {
        await showError(err)
        continue
      }
      await runChatSession(name.trim())
      hideCursor()
      continue
    }

    // action === 'select'
    const session = sessions[result.index]
    showCursor()
    await runChatSession(session.name)
    hideCursor()
  }
}
