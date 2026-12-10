// Receives Obsydyn's opt-in, anonymous reports and stores one data point per launcher source in
// Workers Analytics Engine. Nothing is kept that names a person, a device or a game: no IP
// address, no ID, only the app version, the operating system and per-source counts.

const SOURCE = /^[a-z0-9_]{1,32}$/
const OS = new Set(['windows', 'linux', 'macos', 'other'])
const MAX_BODY = 8 * 1024

function bad(msg) {
  return new Response(msg, { status: 400 })
}

/** The report, checked field by field; anything else is dropped. */
export function clean(r) {
  if (!r || typeof r !== 'object') return null
  const version = typeof r.version === 'string' && /^\d+\.\d+\.\d+$/.test(r.version) ? r.version : null
  const os = OS.has(r.os) ? r.os : null
  const distro = typeof r.distro === 'string' && /^[a-z0-9._-]{0,24}$/.test(r.distro) ? r.distro : ''
  if (!version || !os || !Array.isArray(r.sources) || r.sources.length > 40) return null
  const n = v => (Number.isInteger(v) && v >= 0 && v < 100000 ? v : 0)
  const sources = r.sources
    .filter(s => s && SOURCE.test(s.id))
    .map(s => ({ id: s.id, present: s.present === true, games: n(s.games), failing: n(s.failing) }))
  return { version, os, distro, sources, games: n(r.games), added: n(r.added) }
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url)
    if (req.method === 'GET' && url.pathname === '/') return new Response('Obsydyn reports: send POST /v1/report')
    if (req.method !== 'POST' || url.pathname !== '/v1/report') return new Response('Not found', { status: 404 })
    const text = await req.text()
    if (text.length > MAX_BODY) return bad('too large')
    let r
    try { r = clean(JSON.parse(text)) } catch { return bad('not JSON') }
    if (!r) return bad('not a report')
    // one point for the whole report, then one per source
    env.REPORTS.writeDataPoint({ indexes: ['report'], blobs: ['report', r.version, r.os, r.distro], doubles: [r.games, r.added, r.sources.length] })
    for (const s of r.sources) {
      env.REPORTS.writeDataPoint({ indexes: [s.id], blobs: ['source', r.version, r.os, r.distro, s.id, s.present ? 'present' : 'absent'], doubles: [s.games, s.failing] })
    }
    return new Response(null, { status: 204 })
  },
}
