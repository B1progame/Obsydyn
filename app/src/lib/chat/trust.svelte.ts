// "Anna has a new device": what Rust knows about new devices (crate trust.rs), and the question before a
// message is sealed to someone whose compared safety number has changed.
import { on, call } from '../online.svelte'

export type Seen = { fresh: number; checked: boolean; held: boolean }
export const trust = $state({
  people: {} as Record<string, Seen>,
  /** names of own devices that are new */
  own: [] as string[],
  ask: null as { chat: string; who: string[]; answer(send: boolean): void } | null,
})

export async function loadTrust() {
  try {
    const v = await call<{ people: Record<string, Seen>; own: string[] }>('chat_trust')
    trust.people = v?.people ?? {}
    trust.own = v?.own ?? []
  } catch { /* not linked or locked: no chat, nothing to say */ }
}

export async function mark(user: string, what: 'seen' | 'compared' | 'send') {
  await call('chat_trust_mark', { user, what }).catch(() => {})
  await loadTrust()
  if (trust.ask && !trust.ask.who.some(u => trust.people[u]?.held)) trust.ask.answer(true)
}

/** A send came back as "held": ask, and say whether it may be tried again. */
export async function askHeld(chat: string): Promise<boolean> {
  while (trust.ask) await new Promise(r => setTimeout(r, 300))
  await loadTrust()
  const group = on.v?.groups?.find(g => g.id === chat)
  const who = (group ? group.members.map(m => m.id) : [chat]).filter(u => trust.people[u]?.held)
  if (!who.length) return true
  return new Promise(resolve => {
    trust.ask = { chat, who, answer(send) { trust.ask = null; resolve(send) } }
  })
}

export async function sendAnyway() {
  const ask = trust.ask
  if (!ask) return
  for (const u of ask.who) await call('chat_trust_mark', { user: u, what: 'send' }).catch(() => {})
  await loadTrust()
  ask.answer(true)
}
