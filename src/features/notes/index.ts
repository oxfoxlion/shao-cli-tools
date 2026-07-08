import chalk from 'chalk'
import { clearScreen, hideCursor, showCursor, registerRender } from '../../lib/screen.js'
import { waitForKey } from '../../lib/input.js'
import { AuthError } from '../../lib/api.js'
import { clearNoteToolToken } from '../../lib/session.js'
import { ensureNoteAuth } from './auth.js'
import {
  fetchCards, createCard, updateCard, deleteCard,
  fetchBoards, createBoard, updateBoard, deleteBoard, fetchBoardDetail,
  createCardInBoard, attachCardToBoard, removeCardFromBoard,
  apiErrorMessage,
  type NoteCard, type NoteBoard,
} from './client.js'
import {
  showCardList, showCardDetail, showCardForm, showCardPicker,
  showBoardList, showBoardForm, showBoardDetail,
} from './views.js'

async function showError(err: unknown): Promise<void> {
  let msg: string
  if (err instanceof AuthError) {
    clearNoteToolToken()
    msg = '登入已過期，請重新進入選單登入'
  } else {
    msg = apiErrorMessage(err)
  }
  process.stdout.write(chalk.red(`\n錯誤：${msg}\n`))
  process.stdout.write(chalk.dim('按任意鍵返回...\n'))
  await waitForKey()
}

async function confirmAction(message: string): Promise<boolean> {
  clearScreen()
  process.stdout.write(chalk.yellow(`${message}\nEnter 確認，其他鍵取消\n`))
  return (await waitForKey()) === 'enter'
}

async function showSuccess(message: string): Promise<void> {
  process.stdout.write(chalk.green(`✓ ${message}\n`))
  process.stdout.write(chalk.dim('按任意鍵返回...\n'))
  await waitForKey()
}

// ─── Card detail loop（卡片列表與白板內共用） ─────────────────────────────────

interface CardDetailContext {
  boardId?: number
}

async function runCardDetail(card: NoteCard, ctx: CardDetailContext = {}): Promise<void> {
  let current = card

  while (true) {
    const action = await showCardDetail(current, ctx.boardId !== undefined)
    if (action === 'back') return

    if (action === 'edit') {
      showCursor()
      const form = await showCardForm(current)
      hideCursor()
      if (!form) continue

      clearScreen()
      process.stdout.write(chalk.dim('更新中...\n'))
      try {
        current = await updateCard(current.id, form)
        await showSuccess('已更新')
      } catch (err) {
        await showError(err)
      }
    } else if (action === 'remove' && ctx.boardId !== undefined) {
      if (!await confirmAction(`確認將「${current.title}」從白板移除？（卡片本身保留）`)) continue
      clearScreen()
      process.stdout.write(chalk.dim('移除中...\n'))
      try {
        await removeCardFromBoard(ctx.boardId, current.id)
        await showSuccess('已從白板移除')
        return
      } catch (err) {
        await showError(err)
      }
    } else if (action === 'delete') {
      if (!await confirmAction(`確認刪除卡片「${current.title}」？`)) continue
      clearScreen()
      process.stdout.write(chalk.dim('刪除中...\n'))
      try {
        await deleteCard(current.id)
        await showSuccess('已刪除')
        return
      } catch (err) {
        await showError(err)
      }
    }
  }
}

// ─── Cards ────────────────────────────────────────────────────────────────────

async function runCards(): Promise<void> {
  while (true) {
    clearScreen()
    process.stdout.write(chalk.dim('載入卡片...\n'))

    let cards: NoteCard[]
    try {
      cards = await fetchCards()
    } catch (err) {
      await showError(err)
      return
    }

    const result = await showCardList(cards)
    if (result.action === 'back') return

    if (result.action === 'new') {
      showCursor()
      const form = await showCardForm()
      hideCursor()
      if (!form) continue

      clearScreen()
      process.stdout.write(chalk.dim('建立中...\n'))
      try {
        await createCard(form)
        await showSuccess('卡片已建立')
      } catch (err) {
        await showError(err)
      }
      continue
    }

    await runCardDetail(cards[result.index])
  }
}

// ─── Boards ───────────────────────────────────────────────────────────────────

async function runBoardDetail(boardId: number): Promise<void> {
  while (true) {
    clearScreen()
    process.stdout.write(chalk.dim('載入白板...\n'))

    let detail
    try {
      detail = await fetchBoardDetail(boardId)
    } catch (err) {
      await showError(err)
      return
    }

    const result = await showBoardDetail(detail)

    if (result.action === 'back') return

    if (result.action === 'card') {
      await runCardDetail(detail.cards[result.index], { boardId })
    } else if (result.action === 'newCard') {
      showCursor()
      const form = await showCardForm()
      hideCursor()
      if (!form) continue

      clearScreen()
      process.stdout.write(chalk.dim('建立中...\n'))
      try {
        await createCardInBoard(boardId, form)
        await showSuccess('卡片已建立並加入白板')
      } catch (err) {
        await showError(err)
      }
    } else if (result.action === 'attachCard') {
      clearScreen()
      process.stdout.write(chalk.dim('載入卡片...\n'))

      let allCards: NoteCard[]
      try {
        allCards = await fetchCards()
      } catch (err) {
        await showError(err)
        continue
      }

      const boardCardIds = new Set(detail.cards.map((c) => String(c.id)))
      const candidates = allCards.filter((c) => !boardCardIds.has(String(c.id)))
      if (candidates.length === 0) {
        process.stdout.write(chalk.dim('沒有可加入的卡片（所有卡片都已在白板上）\n'))
        process.stdout.write(chalk.dim('按任意鍵返回...\n'))
        await waitForKey()
        continue
      }

      const index = await showCardPicker(candidates)
      if (index === null) continue

      clearScreen()
      process.stdout.write(chalk.dim('加入中...\n'))
      try {
        await attachCardToBoard(boardId, candidates[index].id)
        await showSuccess('已加入白板')
      } catch (err) {
        await showError(err)
      }
    } else if (result.action === 'edit') {
      showCursor()
      const form = await showBoardForm(detail.board)
      hideCursor()
      if (!form) continue

      clearScreen()
      process.stdout.write(chalk.dim('更新中...\n'))
      try {
        await updateBoard(boardId, form)
        await showSuccess('白板已更新')
      } catch (err) {
        await showError(err)
      }
    } else if (result.action === 'delete') {
      if (!await confirmAction(`確認刪除白板「${detail.board.name}」？（卡片本身保留）`)) continue
      clearScreen()
      process.stdout.write(chalk.dim('刪除中...\n'))
      try {
        await deleteBoard(boardId)
        await showSuccess('白板已刪除')
        return
      } catch (err) {
        await showError(err)
      }
    }
  }
}

async function runBoards(): Promise<void> {
  while (true) {
    clearScreen()
    process.stdout.write(chalk.dim('載入白板...\n'))

    let boards: NoteBoard[]
    try {
      boards = await fetchBoards()
    } catch (err) {
      await showError(err)
      return
    }

    const result = await showBoardList(boards)
    if (result.action === 'back') return

    if (result.action === 'new') {
      showCursor()
      const form = await showBoardForm()
      hideCursor()
      if (!form) continue

      clearScreen()
      process.stdout.write(chalk.dim('建立中...\n'))
      try {
        await createBoard(form.name)
        await showSuccess('白板已建立')
      } catch (err) {
        await showError(err)
      }
      continue
    }

    await runBoardDetail(boards[result.index].id)
  }
}

// ─── Main ─────────────────────────────────────────────────────────────────────

const MENU_ITEMS = ['卡片', '白板', '登出', '回上層'] as const
const TOTAL = MENU_ITEMS.length

export async function runNotes(): Promise<void> {
  clearScreen()
  hideCursor()

  if (!await ensureNoteAuth()) return

  let selected = 0

  const render = (): void => {
    clearScreen()
    hideCursor()
    process.stdout.write(chalk.bold('筆記工具\n\n'))
    MENU_ITEMS.forEach((label, i) => {
      if (i === TOTAL - 2) process.stdout.write(`    ──────────\n`)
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
      if (selected === 0) await runCards()
      else if (selected === 1) await runBoards()
      else if (selected === 2) {
        if (await confirmAction('確認登出筆記工具？（只會清除本機權杖）')) {
          clearNoteToolToken()
          clearScreen()
          await showSuccess('已登出')
          hideCursor()
          return
        }
      } else break
      hideCursor()
    }
  }
}
