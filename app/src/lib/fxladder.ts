// What `reduce_fx: auto` does with what was measured. No screen and no storage here, so it can be tested.
// Step 0: everything. Step 1: the landscape stands still as one picture and the graphics card is free.
// Step 2: "Reduce effects" (no blur) as well.
export type Step = 0 | 1 | 2
export type Ladder = {
  step: Step
  /** this screen really shows 30 pictures a second: that alone is not slowness */
  hz30: boolean
  /** no idle measurement yet in this session */
  first: boolean
  /** step 1 was only taken to see whether the steady 30 is the screen or the landscape */
  probe: boolean
  /** bad measurements in a row while someone was moving around */
  strikes: number
}
export const fresh = (step: Step = 0, hz30 = false): Ladder => ({ step, hz30, first: true, probe: false, strikes: 0 })

/** `ms`: the time between pictures. Average speed and the share of pictures that stayed far too long. */
export function measure(ms: number[], hz30 = false) {
  const all = ms.reduce((a, b) => a + b, 0)
  return { fps: all ? (ms.length * 1000) / all : 0, long: ms.length ? ms.filter(d => d > (hz30 ? 70 : 50)).length / ms.length : 0 }
}
/** 33 ms again and again with next to no jitter. */
export const steady30 = (ms: number[]) => ms.length >= 20 && ms.filter(d => d >= 31 && d <= 36).length >= ms.length * 0.95
export function bad(ms: number[], hz30: boolean) {
  if (!ms.length) return false
  const m = measure(ms, hz30)
  return m.fps < (hz30 ? 23 : 44) || m.long > 0.08
}

/** The ladder after one measurement; `moving` = taken while the focus was being moved. It never steps down. */
export function climb(l: Ladder, ms: number[], moving: boolean): Ladder {
  if (l.step >= 2 || ms.length < 2) return l
  const up = { ...l, step: (l.step + 1) as Step, strikes: 0 }
  if (moving) {
    // until the screen's own speed is known, movement says nothing
    if (l.first || l.probe) return l
    if (!bad(ms, l.hz30)) return { ...l, strikes: 0 }
    return l.strikes ? up : { ...l, strikes: 1 }
  }
  if (l.probe) {
    const seen = { ...l, probe: false, first: false }
    if (steady30(ms)) return { ...seen, step: 0, hz30: true }
    return bad(ms, false) ? { ...seen, step: 2 } : seen
  }
  if (l.first && !l.hz30 && l.step === 0 && steady30(ms)) return { ...l, step: 1, probe: true }
  // a calm moment says nothing about the stutter seen while moving: its strike stays
  return bad(ms, l.hz30) ? { ...up, first: false } : { ...l, first: false }
}

/** What was found counts for three days and for this version of the app, then the best is tried again. */
export const KEEP = 3 * 86400000
export const pack = (l: Ladder, version: string, now: number) => `${l.probe ? 0 : l.step}|${l.hz30 ? 1 : 0}|${version}|${now}`
/** `version` empty: not known yet, so it is not checked. */
export function unpack(saved: string | null, version: string, now: number): Ladder {
  const [step, hz30, ver, at] = (saved ?? '').split('|')
  const age = now - Number(at)
  if (!['0', '1', '2'].includes(step) || !(age >= 0 && age < KEEP) || (version && ver !== version)) return fresh()
  return fresh(Number(step) as Step, hz30 === '1')
}
