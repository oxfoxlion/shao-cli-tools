import { hostname } from 'os'
import chalk from 'chalk'
import { AuthError, NetworkError } from '../../lib/api.js'
import { getNoteToolToken, setNoteToolToken } from '../../lib/session.js'
import { clearScreen, showCursor } from '../../lib/screen.js'
import { waitForKey } from '../../lib/input.js'
import { noteLogin, noteVerify2fa, noteIssuePat, apiErrorMessage } from './client.js'
import { readLine, readSecret } from './views.js'

const PAT_EXPIRES_IN_DAYS = 90

/**
 * Note Tool has its own account system (email + password + optional TOTP 2FA),
 * separate from the shared /auth cookie session. The CLI logs in once to get a
 * JWT, then exchanges it for a long-lived PAT stored in session.json.
 */
export async function ensureNoteAuth(): Promise<boolean> {
  if (getNoteToolToken() !== undefined) return true
  return runNoteLogin()
}

export async function runNoteLogin(): Promise<boolean> {
  clearScreen()
  showCursor()
  process.stdout.write(chalk.bold('筆記工具登入\n\n'))
  process.stdout.write(chalk.dim('使用筆記工具帳號（email + 密碼）登入，尚無帳號請先在網頁版註冊\n'))
  process.stdout.write(chalk.dim('每個步驟按 Ctrl+C 取消\n\n'))

  const email = await readLine('Email：')
  if (email === null || email === '') return false

  const password = await readSecret('密碼：')
  if (password === null || password === '') return false

  try {
    process.stdout.write(chalk.dim('\n登入中...\n'))
    const res = await noteLogin(email, password)

    let jwt: string
    if (res.require2FA === true) {
      if (res.userId === undefined) throw new NetworkError('登入回應格式錯誤')
      const code = await readLine('兩步驟驗證碼（6 位數）：')
      if (code === null || code === '') return false
      process.stdout.write(chalk.dim('驗證中...\n'))
      const verified = await noteVerify2fa(res.userId, code)
      jwt = verified.token
    } else {
      if (res.token === undefined) throw new NetworkError('登入回應格式錯誤')
      jwt = res.token
    }

    process.stdout.write(chalk.dim('簽發 CLI 存取權杖...\n'))
    const pat = await noteIssuePat(jwt, `shao-cli-${hostname()}`, PAT_EXPIRES_IN_DAYS)
    setNoteToolToken(pat.token)

    process.stdout.write(chalk.green(`\n✓ 登入成功，已簽發 CLI 權杖（${PAT_EXPIRES_IN_DAYS} 天有效）\n`))
    process.stdout.write(chalk.dim('按任意鍵繼續...\n'))
    await waitForKey()
    return true
  } catch (err) {
    const msg = err instanceof AuthError
      ? '帳號、密碼或驗證碼錯誤'
      : apiErrorMessage(err)
    process.stdout.write(chalk.red(`\n${msg}\n`))
    process.stdout.write(chalk.dim('按任意鍵返回...\n'))
    await waitForKey()
    return false
  }
}
