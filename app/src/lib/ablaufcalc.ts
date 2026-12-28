// Routines with one button, pure: what a stored routine may hold, and running its steps one by one.
// Only things Obsydyn already does from its own menus; nothing that changes power or security settings.

export type Step =
  | { k: 'output'; id: string; name: string }
  | { k: 'volume'; v: number }
  | { k: 'night'; on: boolean }
  | { k: 'hdr'; on: boolean }
  | { k: 'tv'; on: boolean }
  | { k: 'game'; id: string; name: string }
  | { k: 'app'; id: string; name: string }
  | { k: 'media'; url: string; name: string }
export type Kind = Step['k']
/** seen: the preview was read and the routine was run once, so it starts without asking. */
export interface Routine { id: string; name: string; steps: Step[]; seen: boolean }

export const MAX_STEPS = 8, MAX_ROUTINES = 12

const str = (v: unknown) => typeof v === 'string' && v.length > 0
function ok(s: any): s is Step {
  switch (s?.k) {
    case 'output': case 'game': case 'app': return str(s.id) && str(s.name)
    case 'volume': return Number.isFinite(s.v) && s.v >= 0 && s.v <= 100
    case 'night': case 'hdr': case 'tv': return typeof s.on === 'boolean'
    case 'media': return str(s.url) && s.url.startsWith('https://') && str(s.name)
    default: return false
  }
}

export function parse(raw: string): Routine[] {
  try {
    const l = JSON.parse(raw)
    if (!Array.isArray(l)) return []
    return l.filter(r => str(r?.id) && str(r?.name) && Array.isArray(r.steps)).slice(0, MAX_ROUTINES)
      .map(r => ({ id: r.id, name: r.name, steps: r.steps.filter(ok).slice(0, MAX_STEPS), seen: r.seen === true }))
  } catch { return [] }
}

/** The words for a step: an English key with {0}, and what goes into it. */
export function words(s: Step): [string, string[]] {
  switch (s.k) {
    case 'output': return ['Sound output: {0}', [s.name]]
    case 'volume': return ['Volume {0} %', [String(s.v)]]
    case 'night': return [s.on ? 'Night mode on' : 'Night mode off', []]
    case 'hdr': return [s.on ? 'HDR on' : 'HDR off', []]
    case 'tv': return [s.on ? 'Turn the TV on' : 'Turn the TV off', []]
    default: return ['Open {0}', [s.name]]
  }
}

export interface Failed { at: number; why: string }
/** Every step is tried, in order; one that fails is noted and the next one still runs. */
export async function run(steps: Step[], exec: (s: Step) => Promise<void>): Promise<Failed[]> {
  const failed: Failed[] = []
  for (let at = 0; at < steps.length; at++) {
    try { await exec(steps[at]) } catch (e) { failed.push({ at, why: String(e instanceof Error ? e.message : e) }) }
  }
  return failed
}
