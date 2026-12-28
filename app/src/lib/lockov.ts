// What may open while someone still has to say who they are (a PIN at the start, the lock of a run-out time).
// Pure, tested in tools/lockov.test.mjs.

/** Needed to get past the picker, or to say that something is wrong. Everything else belongs to a signed-in player. */
const AT_PICKER = ['who', 'guide', 'startup', 'kidlock', 'kidcode', 'parentpin', 'padfull', 'padoff', 'btmode', 'restorefail', 'crash', 'playerlook', 'playergames', 'switchclose']

/** `picking`: the profile picker cannot be left without choosing (its PIN is still missing). */
export function mayOpen(name: string, open: string[], picking: boolean): boolean {
  if (picking && open.includes('who')) return AT_PICKER.includes(name)
  if (open.includes('kidlock')) return name !== 'find' && name !== 'control'
  return true
}
