// The one rule for when a game gets the virtual Xbox controller. Pure, tested in tools/padrule.test.mjs.

/** What the game's folder and database entry say (from Rust, `pad_game_input`). */
export type GameInput = {
  /** reads controllers through XInput alone: a DualSense does not exist for it */
  xinput_only: boolean
  /** a PS3 port built on ps3recomp: its own reader takes the short Bluetooth report for the USB one */
  ps3recomp: boolean
  /** anti-cheat, an online shooter or Rocket League: never translated unasked */
  protected: boolean
  /** started through Steam, which translates the pad itself */
  steam: boolean
  /** reads a DualSense itself (SDL, Sony's library, an input library that knows it) */
  native?: boolean
  /** from a list of known games: what it needs */
  known?: 'xbox' | 'real' | null
  /** nothing says whether it has anti-cheat or online play */
  unknown?: boolean
}

export const isPsPad = (id: string) => /054c|dualsense|dualshock|playstation|^wireless controller/i.test(id) && !/xbox/i.test(id)

/** Where the pad goes for one game: translated to an Xbox pad, the real one, or Steam's own translation.
 *  A further output (a virtual DualShock 4) is one more value here. */
export type Out = 'xbox' | 'real' | 'steam'
export type Why = 'no-pad' | 'choice-original' | 'choice-bridge' | 'protected' | 'unknown' | 'listed' | 'native' | 'xinput' | 'recomp' | 'bt-full' | 'steam' | 'plain'
export type Ask = {
  windows: boolean; kbm: boolean; choice: string; psPad: boolean; bt: boolean
  /** "Controller over Bluetooth" is set to Everything */
  everything: boolean
  /** the game was not started by Obsydyn: it may already hold the real pad */
  outside: boolean
  /** Linux: Obsydyn's own virtual pad (linuxpad.rs), for the games it starts */
  linux?: boolean
  input: GameInput | null
}

/** The one decision, strongest reason first. A further source of knowledge fills `GameInput` (`known`). */
export function decide(a: Ask): { out: Out; why: Why } {
  const real = (why: Why) => ({ out: 'real' as const, why }), xbox = (why: Why) => ({ out: 'xbox' as const, why })
  if (!(a.windows || a.linux) || a.kbm || !a.psPad) return real('no-pad')
  // a game already running cannot be told to leave the real pad there: it would see two
  if (a.linux && a.outside) return real('plain')
  if (a.choice === 'original') return real('choice-original')
  if (a.choice === 'bridge') return xbox('choice-bridge')
  const i = a.input
  if (i?.protected) return real('protected')
  if (i?.known === 'real') return real('listed')
  // a game that reads a DualSense itself keeps it: triggers, haptics and PlayStation pictures stay
  if (i?.native) return real('native')
  const needs: Why | null = !i ? null : i.known === 'xbox' ? 'listed' : i.xinput_only ? 'xinput' : i.ps3recomp && a.bt ? 'recomp' : null
  if (needs && i!.steam) return { out: 'steam', why: 'steam' }
  // nothing says it has no anti-cheat: only the person decides that (the page asks after a play)
  if (needs && i!.unknown) return real('unknown')
  if (needs) return xbox(needs)
  if (!a.outside && a.everything && a.bt && i && !i.unknown) return xbox('bt-full')
  return real('plain')
}

export const bridgeRule = (a: Ask) => decide(a).out === 'xbox'

/** A button layout or the gyro as a stick needs the virtual Xbox controller too. What is set for all games never
 *  brings one into a protected game: only a layout made for that game, or the person's choice for it, does. */
export const mayRemap = (i: GameInput | null, choice: string, ownLayout: boolean) => !i?.protected || choice === 'bridge' || ownLayout

/** Translating it could get an account blocked, or nothing says it cannot. */
export const risky = (i: GameInput | null) => !!i && (i.protected || !!i.unknown)

export type Listed = { store?: string; ids?: string[]; title: string; needs: 'xbox' | 'real' }
/** data/controller.json as it came, shipped or fetched: anything else in it is left out. */
export function parseList(j: unknown): Listed[] {
  const g = (j as { games?: unknown })?.games
  return Array.isArray(g) ? g.filter(e => e && typeof e.title === 'string' && (e.needs === 'xbox' || e.needs === 'real')) : []
}
const plain = (t: string) => t.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase()
export function listed(list: Listed[], g: { source: string; native_id?: string | null; title: string }): 'xbox' | 'real' | null {
  const e = list.find(x => x.store === g.source && !!g.native_id && x.ids?.includes(g.native_id)) ?? list.find(x => plain(x.title) === plain(g.title))
  return e?.needs ?? null
}

/** Another program left the pad in the full report, where plain games see nothing: offer the reset first. */
export function offerReset(a: { windows: boolean; kbm: boolean; bt: boolean; enhanced: boolean; choice: string; bridge: boolean }): boolean {
  return a.windows && !a.kbm && a.bt && a.enhanced && !a.bridge && a.choice !== 'original'
}
