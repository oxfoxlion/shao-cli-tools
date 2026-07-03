import chalk from 'chalk'
import { BASE_URL, AuthError, NetworkError, apiGet, apiPost } from './api.js'
import { setAppSession, clearAppSession } from './session.js'
import { clearScreen, hideCursor, showCursor, registerRender } from './screen.js'
import { waitForKey } from './input.js'

export interface AuthUser {
  id: string
  email: string | null
  displayName: string | null
  nickname: string | null
  twoFactorEnabled: boolean
  hasPassword: boolean
  hasPin: boolean
  googleLinked: boolean
  discordLinked: boolean
  createdAt: string
  lastLoginAt: string | null
}

async function authRequest(path: string, body: Record<string, string>): Promise<AuthUser> {
  let response: Response
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch (err) {
    throw new NetworkError(`無法連線到伺服器：${(err as Error).message}`)
  }

  if (response.status === 401) throw new AuthError()
  if (!response.ok) throw new NetworkError(`伺服器錯誤：${response.status}`)

  const setCookie = response.headers.get('set-cookie')
  if (setCookie) {
    const match = setCookie.match(/app_session=([^;]+)/)
    if (match) setAppSession(match[1])
  }

  const data = await response.json() as { user?: AuthUser; require2FA?: boolean }
  if (data.require2FA) throw new NetworkError('此帳號已啟用兩步驟驗證，請改用網頁版登入')
  if (!data.user) throw new NetworkError('登入回應格式錯誤')
  return data.user
}

export const fetchMe = (): Promise<{ user: AuthUser }> =>
  apiGet<{ user: AuthUser }>('/auth/me')

export const login = (nickname: string, pin: string): Promise<AuthUser> =>
  authRequest('/auth/login', { nickname, pin })

export const register = (nickname: string, pin: string): Promise<AuthUser> =>
  authRequest('/auth/register', { nickname, pin })

export async function logout(): Promise<void> {
  await apiPost('/auth/logout')
  clearAppSession()
}

function readLineRaw(prompt: string): Promise<string | null> {
  return new Promise((resolve) => {
    process.stdout.write(prompt)
    let buf = ''
    const onData = (data: string) => {
      if (data === '\r' || data === '\n') {
        process.stdin.off('data', onData)
        process.stdout.write('\n')
        resolve(buf.trim())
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

function readPinRaw(prompt: string): Promise<string | null> {
  return new Promise((resolve) => {
    process.stdout.write(prompt)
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
      } else if (/^\d$/.test(data) && buf.length < 6) {
        buf += data
        process.stdout.write('*')
      }
    }
    process.stdin.on('data', onData)
  })
}

/**
 * 確認登入狀態；未登入時導引使用者透過共用帳號（/auth）登入或註冊。
 * 所有功能模組共用此流程，確保同一組帳號的 session 跨模組通用。
 */
export async function ensureAuth(subtitle?: string): Promise<AuthUser | null> {
  try {
    const res = await fetchMe()
    return res.user
  } catch (err) {
    if (!(err instanceof AuthError)) {
      if (err instanceof NetworkError) {
        process.stdout.write(chalk.red(`\n錯誤：${err.message}\n`))
        process.stdout.write(chalk.dim('按任意鍵返回...\n'))
        await waitForKey()
      }
      return null
    }
  }

  const items = ['登入', '註冊', '取消']
  let selected = 0

  const render = (): void => {
    clearScreen()
    hideCursor()
    process.stdout.write(chalk.bold('需要登入\n\n'))
    if (subtitle) process.stdout.write(`${subtitle}\n\n`)
    items.forEach((label, i) => {
      if (i === 2) process.stdout.write(`    ──────────\n`)
      process.stdout.write(i === selected ? chalk.cyan(`  ▶ ${label}\n`) : `    ${label}\n`)
    })
    process.stdout.write(chalk.dim('\n↑↓ 移動  Enter 選擇\n'))
  }
  registerRender(render)
  render()

  let choice = -1
  while (true) {
    const key = await waitForKey()
    if (key === 'q' || key === 'ctrl+c') return null
    if (key === 'up' || key === 'k') { selected = (selected - 1 + 3) % 3; render() }
    else if (key === 'down' || key === 'j') { selected = (selected + 1) % 3; render() }
    else if (key === 'enter') { choice = selected; break }
  }

  if (choice === 2) return null

  clearScreen()
  showCursor()
  process.stdout.write(chalk.bold(`${items[choice]}\n\n`))
  process.stdout.write(chalk.dim('每個步驟按 Ctrl+C 取消\n\n'))

  const nickname = await readLineRaw('暱稱：')
  if (!nickname) return null

  const pin = await readPinRaw('6 位 PIN：')
  if (pin === null) return null
  if (pin.length !== 6) {
    process.stdout.write(chalk.red('\nPIN 必須為 6 位數字\n'))
    process.stdout.write(chalk.dim('按任意鍵返回...\n'))
    await waitForKey()
    return null
  }

  try {
    clearScreen()
    process.stdout.write(chalk.dim('處理中...\n'))
    const user = choice === 0 ? await login(nickname, pin) : await register(nickname, pin)
    process.stdout.write(chalk.green('✓ 登入成功\n'))
    process.stdout.write(chalk.dim('按任意鍵繼續...\n'))
    await waitForKey()
    return user
  } catch (err) {
    const msg = err instanceof NetworkError
      ? err.message
      : err instanceof AuthError
        ? '暱稱或 PIN 錯誤'
        : '發生錯誤，請稍後再試'
    process.stdout.write(chalk.red(`\n${msg}\n`))
    process.stdout.write(chalk.dim('按任意鍵返回...\n'))
    await waitForKey()
    return null
  }
}
