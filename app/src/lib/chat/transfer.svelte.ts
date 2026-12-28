// History from one of the account's devices to another (src-tauri/src/handx.rs does all of it): what the
// friends page shows, and the calm note when another device asks while the page is closed.
import { native } from '../api'
import { call, errorText, on, openChat } from '../online.svelte'
import { toast, hasOv } from '../state.svelte'
import { tf } from '../lang.svelte'

export type View = {
  offer: boolean
  own: { state: 'open' | 'sending' | 'sent' | 'denied'; code: string } | null
  question: { id: string; device: string; label: string; code: string } | null
  got: number | null
}

export const transfer = $state({
  view: null as View | null,
  /** a piece is on its way: sending from here or arriving here */
  step: null as { kind: 'send' | 'take'; done: number; total: number } | null,
  busy: false,
})

let told = ''
async function run(cmd: string, args: Record<string, unknown> = {}, quiet = false) {
  if (!on.v?.linked || !on.v.approved || !on.v.chat) { transfer.view = null; return }
  transfer.busy = true
  try {
    const before = transfer.view?.got
    transfer.view = await call<View>(cmd, args)
    const q = transfer.view.question
    if (q && q.id !== told && !hasOv('friends')) { told = q.id; toast(tf('Your device “{0}” would like your earlier messages. Open Friends.', q.label), 6000) }
    // the messages are here: the open chat shows them without leaving it
    if (transfer.view.got != null && before == null && on.chat) void openChat(on.chat)
  } catch (e) {
    if (!quiet && String(e) !== 'locked') toast(errorText(e))
  } finally { transfer.busy = false; transfer.step = null }
}

let again = false
let running: Promise<void> | null = null
/** looks what waits; calls that arrive meanwhile are answered by one more look */
export function sync(): Promise<void> {
  if (running) { again = true; return running }
  return (running = (async () => {
    do { again = false; await run('online_transfer', {}, true) } while (again)
  })().finally(() => { running = null }))
}
export const askHistory = () => run('online_transfer_ask')
export const cancelHistory = () => run('online_transfer_cancel')
export const answerHistory = (yes: boolean) => { const q = transfer.view?.question; return q ? run('online_transfer_answer', { id: q.id, code: q.code, yes }) : Promise.resolve() }
export async function historyRead() {
  if (transfer.view) { transfer.view.got = null; transfer.view.offer = false }
  if (native) await call('online_transfer_done').catch(() => {})
}

let started = false
export async function startTransfer() {
  if (!native || started) return
  started = true
  const { listen } = await import('@tauri-apps/api/event')
  await listen('online-history', () => void sync())
  await listen<{ kind: '' | 'send' | 'take'; done: number; total: number }>('online-history-step', e => { transfer.step = e.payload.kind ? { kind: e.payload.kind, done: e.payload.done, total: e.payload.total } : null })
  void sync()
}
