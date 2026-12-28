// The browser preview's pretend parents' view and child account.
// `localStorage['obsydyn.online.mock'] = "child"` shows the child's side.
let server = { username: 'kiddo', displayName: 'Kiddo', locked: false, opensAt: 0, by: '', switchedOn: false, calls: false, friends: false, groups: false,
  reports: [{ id: 'r1', reason: 'insult', note: 'Keeps writing nasty things.', at: Date.now() - 7200000, username: 'max', displayName: 'Max', messages: [{ at: Date.now() - 7300000, mine: false, text: 'Nobody likes you.' }] }] }
let bedtime = false

export function manageMock(cmd: string, args: Record<string, unknown>): unknown {
  const child = typeof localStorage !== 'undefined' && localStorage.getItem('obsydyn.online.mock') === 'child'
  switch (cmd) {
    case 'manage_children': return [{ profile: 2, name: 'Kiddo', linked: true, asked: true }]
    case 'manage_open': return { state: 'managed', server, bedtime, has_bedtime: true }
    case 'manage_change': {
      const c = args.change as Record<string, unknown>
      if (typeof c.bedtime === 'boolean') bedtime = c.bedtime
      const next = { ...server }
      for (const k of ['calls', 'friends', 'groups'] as const) if (typeof c[k] === 'boolean') next[k] = c[k] as boolean
      if (typeof c.locked === 'boolean') { next.locked = next.switchedOn = c.locked; next.opensAt = c.locked && c.for !== 'open' ? Date.now() + 3600000 * 3 : 0 }
      return (server = next)
    }
    case 'manage_mine': return { managed: child || /[?&]locked=1/.test(location.search), locked: /[?&]locked=1/.test(location.search), opensAt: 0, by: '', calls: false, friends: false, groups: false, infoSeen: 1 }
    default: return null
  }
}
