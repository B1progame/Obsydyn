// The volume from before each running game started, oldest first. Games share the PC's one volume, so when one that is
// not the newest ends, the newer one takes over what it remembered.
export type Kept = { id: string; before: number | null }

function cut(list: Kept[], i: number) {
  const [gone] = list.splice(i, 1)
  if (list[i]) list[i].before = gone.before
  return gone
}

/** A game starts while `now` is the volume. Entries of games that no longer run are dropped first. */
export function keep(list: Kept[], id: string, now: number | null, running: string[]) {
  let dropped: number | null = null
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i].id === id || running.includes(list[i].id)) continue
    const newest = i === list.length - 1
    const gone = cut(list, i)
    if (newest) dropped = gone.before
  }
  // a game started again by the same start keeps what it had
  if (!list.some(k => k.id === id)) list.push({ id, before: dropped ?? now })
}

/** A game ended. `own`: the volume now is this game's (it is the newest); `back`: the volume to set again. */
export function release(list: Kept[], id: string): { own: boolean; back: number | null } {
  const i = list.findIndex(k => k.id === id)
  if (i < 0) return { own: !list.length, back: null }
  const own = i === list.length - 1
  const gone = cut(list, i)
  return { own, back: own ? gone.before : null }
}
