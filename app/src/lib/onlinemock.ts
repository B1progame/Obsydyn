// The browser preview's pretend online account. `localStorage['obsydyn.online.mock']` picks the scene:
// "linked", "off" (default: not linked), "none" (no server yet), "child", "waiting".
const scene = () => (typeof localStorage === 'undefined' ? 'off' : localStorage.getItem('obsydyn.online.mock') ?? 'off')
let linked: boolean | null = null
let shared = { show: false, start: false, trophies: false }
const muted: Record<string, number | null> = {}
const blocked: Record<string, boolean> = {}

const person = (id: string, username: string, name: string, online = false, unread = 0) => ({ id, username, name, online, unread })
const NOW = Date.now()
const chat = [
  { id: 'mock-m01', conv: 'u1', from: 'u1', mine: false, at: NOW - 620000, text: 'Are you up for a round tonight?' },
  { id: 'mock-m02', conv: 'u1', from: 'me', mine: true, at: NOW - 560000, text: 'After dinner, around eight.' },
  { id: 'mock-m03', conv: 'u1', from: 'u1', mine: false, at: NOW - 500000, text: 'Great. I will set up the map and bring the others.' },
  { id: 'mock-m04', conv: 'u1', from: 'me', mine: true, at: NOW - 430000, text: 'See you then.' },
]

// every kind of thing the website can send, for the preview (`obsydyn.online.mock.rich`)
let n = 0
const file = (i: string, kind: string, w: number, h: number) => ({ id: i.repeat(22), kind, mime: kind === 'video' ? 'video/mp4' : 'image/jpeg', size: 4_200_000, w, h, key: 'k'.repeat(43), hash: 'h'.repeat(43), preview: { w: 4, h: 3, d: 'MDxaQFB4WmqUfIy0LDhQPExwWGiMeIisKDNIOEhoVGSEcICg' } })
const rich = [
  { id: 'rich-0001', conv: 'u1', from: 'u1', mine: false, at: NOW - 400000, text: 'This one is huge', fx: { r: [[12, 16, 'big']] } },
  { id: 'rich-0002', conv: 'u1', from: 'u1', mine: false, at: NOW - 380000, text: '', sticker: 'gg' },
  { id: 'rich-0003', conv: 'u1', from: 'me', mine: true, at: NOW - 360000, text: 'Look at this view', media: [file('A', 'photo', 1600, 900)], dev: 'd1' },
  { id: 'rich-0004', conv: 'u1', from: 'u1', mine: false, at: NOW - 340000, text: '', media: [file('B', 'photo', 900, 900), file('C', 'video', 1280, 720)], dev: 'd1' },
  { id: 'rich-0005', conv: 'u1', from: 'u1', mine: false, at: NOW - 300000, text: 'Do not tell anyone', fx: { b: 'loud' } },
  { id: 'rich-0006', conv: 'u1', from: 'me', mine: true, at: NOW - 280000, text: 'Deleted soon' },
  { id: 'rich-0007', conv: 'u1', from: 'me', mine: true, at: NOW - 270000, text: '', del: { id: 'rich-0006', at: NOW - 280000 } },
  { id: 'rich-0008', conv: 'u1', from: 'u1', mine: false, at: NOW - 260000, text: '', re: { id: 'rich-0003', r: 'heart' } },
  { id: 'rich-0009', conv: 'u1', from: 'me', mine: true, at: NOW - 250000, text: '', re: { id: 'rich-0005', r: 'laugh' } },
  { id: 'rich-0010', conv: 'u1', from: 'u1', mine: false, at: NOW - 200000, text: '', pg: { n: 'Hollow Knight', k: 'steam', i: '367520' } },
  { id: 'rich-0011', conv: 'u1', from: 'me', mine: true, at: NOW - 190000, text: '', pg: { n: 'Rocket League', k: 'epic', i: 'Sugar' } },
]

export function onlineMock(cmd: string, args: Record<string, unknown>): unknown {
  const s = scene()
  const isLinked = linked ?? (s === 'linked' || s === 'child' || s === 'waiting')
  switch (cmd) {
    case 'online_sharing_set': shared = { show: !!args.show, start: !!args.start, trophies: !!args.trophies }; return null
    case 'online_mute': muted[String(args.conv)] = args.hours === null ? null : args.hours ? Date.now() + Number(args.hours) * 3600000 : 0; return null
    case 'online_block': blocked[String(args.user)] = !!args.on; return null
    case 'online_friend_trophies': return args.user === 'u1' ? { earned: 148, total: 260, games: 11, showcase: [{ name: 'Night owl', game: 'Celeste' }], latest: [{ name: 'Explorer', game: 'Hollow Knight', at: NOW - 3600000 }] } : null
    case 'online_typing': return null
    case 'chat_social': return args.what === 'plans' ? [{ id: 'p1', owner: 'u1', conv: 'u1', group: false, at: NOW + 26 * 3600000, answers: { u1: 'yes' }, text: { title: 'Friday round', games: ['Portal 2'], note: '' } }]
      : args.what === 'report_people' ? { people: [{ id: 'u1', username: 'mika', displayName: 'Mika' }] } : args.what === 'report' ? false : null
    case 'online_state': return {
      pcShow: shared.show, pcStart: shared.start, trophies: shared.trophies,
      available: s !== 'none', linked: isLinked, restricted: s === 'child', approved: true, chat: true, parentPin: true,
      account: s === 'waiting' ? 'waiting' : 'approved', connected: s !== 'waiting', latencyMs: 38, shortCheck: '482 913 551 207', profile: 1,
      me: person('me', 'player', 'Player', true),
      friends: isLinked && s !== 'waiting' ? [person('u1', 'mira', 'Mira', true, 2), person('u2', 'jonas', 'Jonas', true), person('u3', 'kim', 'Kim')].map(p => ({ ...p, muted: muted[p.id] ?? null, blocked: !!blocked[p.id] })) : [],
      groups: isLinked && s !== 'waiting' ? [{ id: 'g1', name: 'Weekend', members: [{ id: 'u1', username: 'mara', name: 'Mara' }, { id: 'u2', username: 'jonas', name: 'Jonas' }], unread: 0 }] : [],
      incoming: isLinked && s !== 'waiting' ? [person('u4', 'noor', 'Noor')] : [],
      outgoing: isLinked && s !== 'waiting' ? [person('u5', 'alex', 'Alex')] : [],
      unread: isLinked && s !== 'waiting' ? 2 : 0,
    }
    case 'online_server_get': return { url: 'http://localhost:8787', name: 'Obsydyn Online', restricted: false }
    case 'online_server_check': return { url: String(args.address), name: 'Obsydyn Online' }
    case 'online_server_set': return 'Obsydyn Online'
    case 'online_lite_find': return { id: 'u-mika', username: 'mika', name: 'Mika', picture: null, server: 'https://hub.example.org', matches: 'same', later: false }
    case 'online_lite_later': return null
    case 'online_lite_start': return 'BCDF-2345'
    case 'online_lite_approve': return new Promise(done => setTimeout(done, 60000))
    case 'online_link_start': return { userCode: 'BCDF-2345', shortCheck: '482 913 551 207', verifyUrl: 'http://localhost:8787/#/link', qr: mockQr(), expiresIn: 600, interval: 3 }
    case 'online_link_poll': return 'pending'
    case 'online_transfer': return JSON.parse(localStorage.getItem('obsydyn.online.mock.transfer') ?? '{"offer":false,"own":null,"question":null,"got":null}')
    case 'online_unlink': linked = false; return 'ok'
    case 'online_history': return args.user === 'u1' ? (scene() === 'linked' && localStorage.getItem('obsydyn.online.mock.rich') ? [...chat, ...rich] : chat) : []
    case 'chat_send': {
      const p = args.payload as { text: string; st?: string; fx?: unknown; del?: [string, number]; re?: [string, string]; media?: Record<string, unknown>[]; nc?: number }
      return {
        id: 'sent-' + ++n + '-000000', conv: args.user, from: 'me', mine: true, at: Date.now(), text: p.del || p.re || p.nc ? '' : p.text, sticker: p.st, fx: p.fx,
        ...(p.del ? { del: { id: p.del[0], at: p.del[1] } } : {}), ...(p.re ? { re: { id: p.re[0], r: p.re[1] } } : {}),
        ...(p.media ? { media: p.media.map(m => ({ id: m.i, kind: m.k, mime: m.m, size: m.s, w: m.w, h: m.h, dur: m.d, key: m.key, hash: m.x })) } : {}),
      }
    }
    case 'chat_gallery': return [{ token: 0, name: 'Hollow Knight', mime: 'image/png', size: 2_400_000, ts: NOW - 3600000, thumb: '' }, { token: 1, name: 'Forza Horizon 5 clip.mp4', mime: 'video/mp4', size: 48_000_000, ts: NOW - 90000000, thumb: '' }]
    case 'online_send': return { id: 'm' + Math.random(), conv: args.user, mine: true, at: Date.now(), text: args.text }
    case 'online_safety': return '48213 09574 66120 31845 90266 17439 52087 63901 24758 80316 45592 07124'
    case 'online_request': return 'pending'
    default: return null
  }
}

/** A stand-in pattern in the shape of a QR code (the app draws the real one). */
function mockQr() {
  let d = ''
  for (let y = 0; y < 25; y++) for (let x = 0; x < 25; x++) {
    const eye = (cx: number, cy: number) => x >= cx && x < cx + 7 && y >= cy && y < cy + 7 && (x === cx || x === cx + 6 || y === cy || y === cy + 6 || (x > cx + 1 && x < cx + 5 && y > cy + 1 && y < cy + 5))
    const corner = (x < 8 && y < 8) || (x > 16 && y < 8) || (x < 8 && y > 16)
    if (eye(0, 0) || eye(18, 0) || eye(0, 18) || (!corner && (x * 7 + y * 13 + ((x * y) % 5)) % 3 === 0)) d += `M${x + 2} ${y + 2}h1v1h-1z`
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 29 29"><rect width="29" height="29" fill="#fff"/><path d="${d}" fill="#000"/></svg>`
}
