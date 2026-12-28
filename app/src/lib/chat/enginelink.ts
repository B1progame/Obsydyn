// Starting, stopping and talking to the call engine in one order, and dropping old pictures. Kept free of
// Svelte so tools/callengine.test.mjs can run it.

type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>
export type Hooks = {
  /** what a fresh engine has to know before the first wish */
  greet(): [string, unknown][]
  /** the engine is over (or about to be): forget what it showed */
  gone(): void
  /** it did not start, or died by itself; `why` is Rust's word for it */
  failed(why: string, during: string): void
}

export function engineLink(invoke: Invoke, hooks: Hooks) {
  let running = false
  /** counts the engines: what was meant for an earlier one is not handed to a later one */
  let epoch = 0
  let stopping = 0
  let line: Promise<unknown> = Promise.resolve()

  function end() {
    running = false // first: nothing that reacts to the reset below may start the next one
    epoch++
    hooks.gone()
  }
  const stopNow = () => invoke('engine_stop').catch(() => {})

  return {
    get running() { return running },
    /** may what arrives from an engine be believed? Not while an old one is still closing */
    get hearing() { return running && stopping === 0 },
    /** Messages arrive in order; the first one starts the engine. */
    send(name: string, data: unknown = {}): Promise<boolean> {
      const first = !running
      running = true
      const mine = epoch
      const all: [string, unknown][] = [...(first ? hooks.greet() : []), [name, data]]
      const next = line.then(async () => {
        if (mine !== epoch) return false
        try {
          for (const [n, d] of all) await invoke('engine_send', { name: n, data: d })
          return true
        } catch (e) {
          if (mine !== epoch) return false
          end()
          await stopNow()
          hooks.failed(String(e), name)
          return false
        }
      })
      line = next
      return next
    },
    /** microphone and camera are off once this resolves */
    stop(): Promise<unknown> {
      if (!running) return line
      end()
      stopping++
      return (line = line.then(stopNow).then(() => { stopping-- }))
    },
    /** the engine went by itself */
    died(why: string) {
      if (!running || stopping) return
      end()
      hooks.failed(why, 'gone')
    },
  }
}

/** One picture per stream may be on its way to the screen; newer ones are dropped meanwhile, never queued. */
export function frameGate(lost: number) {
  const out = new Map<string, number>()
  return {
    take(id: string, now: number) {
      const at = out.get(id)
      if (at !== undefined && now - at < lost) return false
      out.set(id, now)
      return true
    },
    shown(id: string) { out.delete(id) },
  }
}
