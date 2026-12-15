// The phone controller in the interface: answers phones that want to join (the PIN is checked here,
// where the profiles live), and turns a phone's input into menu moves when there is no virtual pad.
import { api, type PhoneSeat } from './api'
import { app, toast, profile } from './state.svelte'

export const phone = $state({ seats: [] as PhoneSeat[], started: false })
/** Which on-screen keyboard (the newest one) the phone's text box is filling. */
export const fieldOwner = { id: 0 }
const COLORS = ['#7aa2ff', '#ff8fa8', '#7be0b6', '#ffc66d', '#b79bff', '#6fd3ff', '#ff9e6d']
const colorOf = (i: number) => COLORS[i % COLORS.length]

/** What a phone shows on "who is playing". */
/** Which button symbols a phone draws by default: PlayStation's when a PlayStation controller is the one connected here, otherwise Xbox's. */
const symbolStyle = () => ([...(navigator.getGamepads?.() ?? [])].some(p => p?.connected && /054c|dualsense|dualshock|playstation/i.test(p.id)) ? 'ps' : 'xbox')
// the list a phone was shown: a join names a place in it, and the person is found by id even if the list changed since
let sent: (number | null)[] = []
export const phoneProfiles = () => { sent = app.profiles.map(p => p.id); return app.profiles.map((p, i) => ({ name: p.name, color: colorOf(i), pin: !!p.pin, style: symbolStyle() })) }

let wired = false
export async function startPhone() {
  const info = await api.phoneStart()
  await api.phoneProfiles(phoneProfiles())
  phone.started = true
  if (!wired) {
    wired = true
    // the remote belongs to the profile that is playing: Rust is told on every switch (none while "Who is playing?" is up)
    $effect.root(() => {
      $effect(() => {
        const p = app.ov.includes('who') ? undefined : profile()
        api.phoneActive(p && p.id != null ? p.id : null, p?.name ?? '').catch(() => {})
      })
    })
    phone.seats = await api.phoneSeats().catch(() => [])
    api.onPhone<{ id: number; profile: number | 'guest'; pin: string; device: string }>('phone-join', j => join(j))
    api.onPhone<PhoneSeat[]>('phone-seats', s => {
      const fresh = s.filter(x => !phone.seats.some(o => o.id === x.id))
      for (const x of fresh) toast(`${x.name} joined with a phone`, 4000)
      phone.seats = s
    })
    api.onPhone<string>('phone-key', k => key(k))
    api.onPhone<string>('phone-text', t => type(t))
    api.onPhone<{ v: string; submit: boolean }>('phone-field', d => window.dispatchEvent(new CustomEvent('obs-phone-field', { detail: d })))
    api.onPhone<string>('phone-voice', t => heard(t))
    api.onPhone<[number, number[]]>('phone-pad', ([, s]) => pad(s))
  }
  return info
}

function join(j: { id: number; profile: number | 'guest'; pin: string; device: string }) {
  if (j.profile === 'guest') { api.phoneReply(j.id, { ok: true, name: 'Guest', color: '#c9ced8' }); return }
  const at = sent[j.profile]
  const p = app.profiles.find(x => x.id === at)
  if (!p) { api.phoneReply(j.id, { ok: false, why: 'That profile is gone. Pick again.' }); return }
  const idx = app.profiles.indexOf(p)
  if (!p.pin) { api.phoneReply(j.id, { ok: true, id: p.id, name: p.name, color: colorOf(idx) }); return }
  // the app counts wrong tries per profile and locks it (30 s after 5, growing), also across reconnects
  api.pinCheck(p.id!, String(j.pin ?? '')).then(r => {
    if (r.ok) api.phoneReply(j.id, { ok: true, id: p.id, name: p.name, color: colorOf(idx) })
    else api.phoneReply(j.id, { ok: false, why: r.locked > 0 ? `Too many tries. Wait ${r.locked >= 90 ? Math.ceil(r.locked / 60) + ' minutes' : r.locked + ' seconds'}.` : 'Wrong PIN' })
  }).catch(() => api.phoneReply(j.id, { ok: false, why: 'Wrong PIN' }))
}

// a key the menus understand, sent as if it was typed
function press(key: string) { window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })) }
const KEYS: Record<string, string> = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', a: 'Enter', b: 'Escape', options: 'o', menu: 'c' }
function key(k: string) {
  if (k === 'home') { import('./nav').then(n => n.goHome()); return }
  if (KEYS[k]) press(KEYS[k])
}

/** Spoken on the phone (its browser recognised it): the Voice card takes it when it is open, otherwise it goes into Find. */
function heard(t: string) {
  if (app.ov.includes('voice')) { window.dispatchEvent(new CustomEvent('obs-phone-voice', { detail: t })); return }
  const go = () => { app.findText = t.slice(0, 60) }
  if (app.ov.includes('find')) { go(); return }
  import('./nav').then(n => n.openFind()).then(go)
}

/** Typed on the phone: into the field that has focus, otherwise into search. */
function type(t: string) {
  const el = document.activeElement
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    el.value += t
    el.dispatchEvent(new Event('input', { bubbles: true }))
    return
  }
  import('./nav').then(n => n.openFind()).then(() => { app.findText = t })
}

// Without a virtual controller the phone's pad moves through the menus: newly pressed buttons are
// keys, and the D-pad or left stick held in one direction repeats like a held arrow key.
let prev = 0, dir = '', next = 0
const BITS: [number, string][] = [[4096, 'Enter'], [8192, 'Escape'], [32768, 'o'], [16, 'c'], [256, 'q'], [512, 'e']]
function pad(s: number[]) {
  const [b, lx, ly] = s
  for (const [bit, k] of BITS) if (b & bit && !(prev & bit)) press(k)
  if (b & 1024 && !(prev & 1024)) key('home')
  prev = b
  const d = b & 1 || ly > 20000 ? 'up' : b & 2 || ly < -20000 ? 'down' : b & 4 || lx < -20000 ? 'left' : b & 8 || lx > 20000 ? 'right' : ''
  const now = performance.now()
  if (d && (d !== dir || now > next)) { press(KEYS[d]); next = now + (d !== dir ? 380 : 140) }
  dir = d
}
