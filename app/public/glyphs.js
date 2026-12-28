// Drawn controller button symbols for the button helper card (no pictures, nothing from any console maker).
// glyphSvg(set, id, height) returns an inline SVG string. Sets: xbox, ps, ns (Nintendo Switch), n64, gc.
const INK = '#eef0fb'
const FILL = 'rgba(255,255,255,.09)'
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
const T = (x, y, s, fs, fill = INK, w = 700) => `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central" font-family="Inter,'Segoe UI',system-ui,sans-serif" font-size="${fs}" font-weight="${w}" fill="${fill}">${esc(s)}</text>`
const disc = (label, ring, r = 13, fs = 15, ink = INK) => `<circle cx="24" cy="16" r="${r}" fill="${FILL}" stroke="${ring}" stroke-width="1.7"/>${T(24, 16.8, label, fs, ink)}`
const pill = (label, fs = 12.5) => `<rect x="4.5" y="6" width="39" height="20" rx="10" fill="${FILL}" stroke="${INK}" stroke-opacity=".7" stroke-width="1.5"/>${T(24, 16.6, label, fs)}`
const line = d => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`
const pillWith = inner => `<rect x="4.5" y="6" width="39" height="20" rx="10" fill="${FILL}" stroke="${INK}" stroke-opacity=".7" stroke-width="1.5"/>${inner}`
const ring = col => `<circle cx="24" cy="16" r="13" fill="${FILL}" stroke="${col}" stroke-width="1.7"/>`
const stick = () => `<circle cx="24" cy="16" r="13" fill="none" stroke="${INK}" stroke-opacity=".5" stroke-width="1.4" stroke-dasharray="2.5 3"/><circle cx="24" cy="16" r="6.5" fill="${FILL}" stroke="${INK}" stroke-width="1.7"/>`
const menu = () => pillWith(line('M17 12.5h14M17 16h14M17 19.5h14'))
const view = () => pillWith(line('M17.5 12.5h9v7h-9z M21.5 12.5v-1.5h9v7h-3'))
const arrow = (d, col) => `${ring(col)}${line(d)}`

const XB = { a: '#8fd19e', b: '#e8808a', x: '#7fb2ee', y: '#ecd27a' }
const PS = {
  cross: ring('#7fa6e8') + line('M18.5 10.5l11 11M29.5 10.5l-11 11'),
  circle: ring('#e8808a') + `<circle cx="24" cy="16" r="5.6" fill="none" stroke="${INK}" stroke-width="1.8"/>`,
  square: ring('#d9a0cf') + `<rect x="18.8" y="10.8" width="10.4" height="10.4" fill="none" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/>`,
  triangle: ring('#7fd1ae') + line('M24 9.8l6 10.4H18z'),
}
const arrowOf = { cu: 'M24 21V10.5M20 14.2l4-4 4 4', cd: 'M24 11v10.5M20 17.8l4 4 4-4', cl: 'M29.5 16H18.5M22.2 12l-4 4 4 4', cr: 'M18.5 16h11M25.8 12l4 4-4 4' }

// neutral: the four face buttons by their place, for any other controller
const place = i => [[24, 6.5], [33.5, 16], [24, 25.5], [14.5, 16]].map(([x, y], n) => `<circle cx="${x}" cy="${y}" r="4.6" fill="${n === i ? INK : FILL}" stroke="${INK}" stroke-opacity="${n === i ? 1 : 0.55}" stroke-width="1.3"/>`).join('')
const home = () => `${ring(INK)}<circle cx="24" cy="16" r="4.5" fill="${INK}"/>`

const SETS = {
  any: {
    a: () => place(2), b: () => place(1), x: () => place(3), y: () => place(0),
    lb: () => pill('L1'), rb: () => pill('R1'), menu: () => menu(), view: () => view(), guide: home,
  },
  xbox: {
    guide: home,
    a: () => disc('A', XB.a), b: () => disc('B', XB.b), x: () => disc('X', XB.x), y: () => disc('Y', XB.y),
    lb: () => pill('LB'), rb: () => pill('RB'), lt: () => pill('LT'), rt: () => pill('RT'), view, menu, rs: stick,
  },
  ps: {
    guide: () => pill('PS'), cross: () => PS.cross, circle: () => PS.circle, square: () => PS.square, triangle: () => PS.triangle, l1: () => pill('L1'), r1: () => pill('R1'), l2: () => pill('L2'), r2: () => pill('R2'),
    create: () => pillWith(line('M18 12.5h12M18 19.5h12') + T(24, 16.2, '', 1)), options: menu, rs: stick,
  },
  ns: {
    a: () => disc('A', INK), b: () => disc('B', INK), x: () => disc('X', INK), y: () => disc('Y', INK),
    l: () => pill('L'), r: () => pill('R'), zl: () => pill('ZL'), zr: () => pill('ZR'),
    minus: () => pillWith(line('M19 16h10')), plus: () => pillWith(line('M19 16h10M24 11v10')), rs: stick,
  },
  n64: {
    a: () => disc('A', '#7fa6e8'), b: () => disc('B', '#8fd19e'),
    cu: () => arrow(arrowOf.cu, '#ecd27a'), cd: () => arrow(arrowOf.cd, '#ecd27a'), cl: () => arrow(arrowOf.cl, '#ecd27a'), cr: () => arrow(arrowOf.cr, '#ecd27a'),
    z: () => pill('Z'), l: () => pill('L'), r: () => pill('R'), start: () => pill('START', 10.5), stick,
  },
  gc: {
    a: () => disc('A', '#8fd19e', 13, 15), b: () => disc('B', '#e8808a', 10, 13),
    x: () => `<ellipse cx="24" cy="16" rx="13" ry="8" fill="${FILL}" stroke="${INK}" stroke-opacity=".8" stroke-width="1.6"/>${T(24, 16.6, 'X', 13)}`,
    y: () => `<ellipse cx="24" cy="16" rx="13" ry="8" fill="${FILL}" stroke="${INK}" stroke-opacity=".8" stroke-width="1.6"/>${T(24, 16.6, 'Y', 13)}`,
    z: () => `<rect x="4.5" y="6" width="39" height="20" rx="10" fill="${FILL}" stroke="#b9a3ec" stroke-width="1.6"/>${T(24, 16.6, 'Z', 12.5)}`,
    l: () => pill('L'), r: () => pill('R'), start: () => pill('START', 10.5), stick,
  },
}

export function glyphSvg(set, id, height = 36) {
  const f = SETS[set] && SETS[set][id]
  const body = f ? f() : pill(String(id).toUpperCase().slice(0, 4), 11)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 32" height="${height}" width="${(height * 48) / 32}" aria-hidden="true">${body}</svg>`
}
