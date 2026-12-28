// Two rules about timing, kept free of Svelte so tools/callguard.test.mjs can run them.

const NO = ['locked', 'chatoff', 'notlinked', 'signedout', 'waiting', 'blocked']
/** Only a clear "no" ends a running call; a busy or unreachable server is asked again later. */
export const endsCall = (error: string) => NO.includes(error)

/** One job that waits a moment (a delete that can be undone). It acts only while `owner` is still who asked. */
export function later(owner: () => unknown, ms: number) {
  let waiting: { run(): Promise<void>; timer: ReturnType<typeof setTimeout> } | null = null
  let running: Promise<void> = Promise.resolve()
  /** do it now; resolves when it is done */
  function flush() {
    if (waiting) {
      clearTimeout(waiting.timer)
      const { run } = waiting
      waiting = null
      running = run()
    }
    return running
  }
  return {
    flush,
    soon(job: (mine: () => boolean) => Promise<void>) {
      void flush() // an earlier one is done now
      const who = owner()
      waiting = { run: () => job(() => owner() === who), timer: setTimeout(flush, ms) }
    },
    undo() {
      if (waiting) clearTimeout(waiting.timer)
      waiting = null
    },
  }
}
