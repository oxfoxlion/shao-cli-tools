import chalk from 'chalk'
import { clearScreen, hideCursor, registerRender } from '../../lib/screen.js'
import { waitForKey } from '../../lib/input.js'
import { NetworkError } from '../../lib/api.js'
import { getText, TEXT_CHUNK_SIZE, type TextChunk } from './client.js'

const FULL_LOAD_CHUNK = 100000

export async function runReader(gid: number, title: string, firstChunk: TextChunk): Promise<void> {
  const totalLength = firstChunk.total_length
  const lines = firstChunk.content.split('\n')
  let loadedChars = firstChunk.offset + firstChunk.content.length
  let loadError: string | null = null
  let offset = 0

  const isFullyLoaded = () => loadedChars >= totalLength

  const appendChunk = (chunk: TextChunk) => {
    // a chunk boundary can split a line in half, so merge the seam
    const parts = chunk.content.split('\n')
    lines[lines.length - 1] += parts[0]
    lines.push(...parts.slice(1))
    loadedChars = chunk.offset + chunk.content.length
  }

  const viewHeight = () => Math.max(5, (process.stdout.rows ?? 24) - 3)
  const clamp = (n: number) => Math.max(0, Math.min(n, lines.length - viewHeight()))

  const render = (statusText?: string) => {
    clearScreen()
    hideCursor()
    const vh = viewHeight()
    offset = clamp(offset)
    const end = Math.min(offset + vh, lines.length)
    const shortTitle = title.length > 50 ? title.slice(0, 49) + '…' : title
    const progress = isFullyLoaded() ? '' : chalk.dim(` · 已載入 ${Math.floor((loadedChars / totalLength) * 100)}%`)
    process.stdout.write(chalk.bold(shortTitle) + chalk.dim(` (行 ${offset + 1}/${lines.length})`) + progress + '\n')

    for (let i = offset; i < end; i++) {
      process.stdout.write(lines[i] + '\n')
    }

    if (statusText) {
      process.stdout.write(chalk.dim(`\n${statusText}\n`))
    } else if (loadError) {
      process.stdout.write(chalk.red(`\n載入下一段失敗：${loadError}（再往下捲會重試）\n`))
    } else {
      process.stdout.write(chalk.dim('\nj/k 移動  d/u 翻頁  g 首行  G 末行  q 返回\n'))
    }
  }
  registerRender(() => render())

  // 使用者捲到接近已載入內容尾端時，抓下一段接上
  const ensureAhead = async (): Promise<void> => {
    while (!isFullyLoaded() && offset + viewHeight() * 2 >= lines.length) {
      render('載入下一段...')
      try {
        const chunk = await getText(gid, loadedChars, TEXT_CHUNK_SIZE)
        if (chunk.content.length === 0) return
        appendChunk(chunk)
        loadError = null
      } catch (err) {
        loadError = err instanceof NetworkError ? err.message : '發生未預期錯誤'
        return
      }
    }
  }

  const loadAll = async (): Promise<void> => {
    while (!isFullyLoaded()) {
      render(`載入全文中... ${Math.floor((loadedChars / totalLength) * 100)}%`)
      try {
        const chunk = await getText(gid, loadedChars, FULL_LOAD_CHUNK)
        if (chunk.content.length === 0) return
        appendChunk(chunk)
        loadError = null
      } catch (err) {
        loadError = err instanceof NetworkError ? err.message : '發生未預期錯誤'
        return
      }
    }
  }

  render()

  while (true) {
    const key = await waitForKey()
    const vh = viewHeight()

    if (key === 'q' || key === 'ctrl+c' || key === 'escape') break
    if (key === 'j' || key === 'down') { offset += 1; await ensureAhead(); render() }
    if (key === 'k' || key === 'up') { offset -= 1; render() }
    if (key === 'd') { offset += vh; await ensureAhead(); render() }
    if (key === 'u') { offset -= vh; render() }
    if (key === 'g') { offset = 0; render() }
    if (key === 'G') { await loadAll(); offset = lines.length - vh; render() }
  }
}
