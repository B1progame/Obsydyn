// Draws Obsydyn's profile pictures: 8 styles x 15 colour palettes = 120 SVG files in public/avatars.
// Run: node scripts/gen-avatars.mjs   (the output is committed; this only needs to run to change them)
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'avatars')
mkdirSync(OUT, { recursive: true })

// [deep, mid, bright, accent]
const PALETTES = [
  ['#0b1026', '#23307a', '#5b7cff', '#b9c8ff'], // indigo
  ['#071a1f', '#0f5a63', '#29c4b8', '#b8fff2'], // teal
  ['#1d0b16', '#6d1f4a', '#ff5d8f', '#ffd0dc'], // rose
  ['#1a1006', '#7a3d0c', '#ff9b2f', '#ffe1b0'], // amber
  ['#0d1a0c', '#2f6420', '#7fd35a', '#dcffc4'], // leaf
  ['#140b24', '#4b1f86', '#a46bff', '#e6d6ff'], // violet
  ['#1f0a0a', '#7c1d1d', '#ff5148', '#ffc9c2'], // ember
  ['#06131f', '#0f4778', '#2ea8ff', '#c4e8ff'], // sky
  ['#17140a', '#5f5316', '#e8c53a', '#fff3b8'], // gold
  ['#0c0c10', '#34343f', '#9aa0b5', '#eef0f7'], // graphite
  ['#0f0716', '#5a1660', '#e04bd6', '#ffd3fa'], // magenta
  ['#04160f', '#0d5a3e', '#34d399', '#c9ffe9'], // mint
  ['#190d05', '#6b3416', '#d9814a', '#ffd9bd'], // copper
  ['#070f1c', '#1d3c6e', '#7ab4ff', '#fff1c7'], // night
  ['#1a0b10', '#3b1d5c', '#ff7a59', '#ffd36b'], // sunset
]

function rng(seed) {
  let s = seed >>> 0 || 1
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296)
}

const wrap = (id, p, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><defs><linearGradient id="bg${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${p[1]}"/><stop offset="1" stop-color="${p[0]}"/></linearGradient><radialGradient id="gl${id}" cx="0.3" cy="0.25" r="0.8"><stop offset="0" stop-color="#fff" stop-opacity="0.22"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs><rect width="256" height="256" fill="url(#bg${id})"/>${body}<rect width="256" height="256" fill="url(#gl${id})"/></svg>`

const STYLES = {
  // a planet with rings and moons
  orbit(p, r) {
    const tilt = -25 + r() * 50, cx = 118 + r() * 20, cy = 122 + r() * 16
    let moons = ''
    for (let i = 0; i < 3; i++) moons += `<circle cx="${30 + r() * 196}" cy="${24 + r() * 60}" r="${2 + r() * 5}" fill="${p[3]}" opacity="${0.5 + r() * 0.5}"/>`
    return `${moons}<g transform="rotate(${tilt} ${cx} ${cy})"><ellipse cx="${cx}" cy="${cy}" rx="104" ry="26" fill="none" stroke="${p[3]}" stroke-width="7" opacity="0.5"/></g><circle cx="${cx}" cy="${cy}" r="${52 + r() * 10}" fill="${p[2]}"/><circle cx="${cx - 16}" cy="${cy - 18}" r="${16 + r() * 8}" fill="${p[3]}" opacity="0.35"/><path d="M${cx - 104 * Math.cos(tilt * Math.PI / 180)} ${cy - 104 * Math.sin(tilt * Math.PI / 180)} A104 26 ${tilt} 0 0 ${cx + 104 * Math.cos(tilt * Math.PI / 180)} ${cy + 104 * Math.sin(tilt * Math.PI / 180)}" fill="none" stroke="${p[3]}" stroke-width="7" stroke-linecap="round"/>`
  },
  // mountain layers under a sun or moon
  peaks(p, r) {
    const sun = `<circle cx="${70 + r() * 116}" cy="${66 + r() * 30}" r="${24 + r() * 12}" fill="${p[3]}"/>`
    const layer = (y, c, o) => {
      let d = `M0 256 L0 ${y}`
      let x = 0
      while (x < 256) { const w = 40 + r() * 60; d += ` L${x + w / 2} ${y - 30 - r() * 60} L${x + w} ${y - r() * 18}`; x += w }
      return `<path d="${d} L256 256 Z" fill="${c}" opacity="${o}"/>`
    }
    return sun + layer(170, p[2], 0.55) + layer(200, p[1], 0.95) + layer(232, p[0], 1)
  },
  // wave bands
  waves(p, r) {
    let s = `<circle cx="${180 + r() * 40}" cy="${60 + r() * 20}" r="${18 + r() * 10}" fill="${p[3]}" opacity="0.9"/>`
    const cols = [p[3], p[2], p[1], p[0]]
    for (let i = 0; i < 4; i++) {
      const y = 120 + i * 34, a = 12 + r() * 12, ph = r() * 64
      let d = `M0 ${y}`
      for (let x = 0; x <= 256; x += 32) d += ` Q${x + 16 - ph % 32} ${y - a} ${x + 32} ${y}`
      s += `<path d="${d} L256 256 L0 256 Z" fill="${cols[i]}" opacity="${i === 0 ? 0.55 : 0.9}"/>`
    }
    return s
  },
  // a faceted gem
  facets(p, r) {
    const cx = 128, cy = 132, w = 78 + r() * 14, top = 60 + r() * 10, mid = 112 + r() * 8, bot = 210
    const pts = { a: [cx - w, mid], b: [cx - w / 2, top], c: [cx + w / 2, top], d: [cx + w, mid], e: [cx, bot], m: [cx, mid] }
    const tri = (q, c, o = 1) => `<polygon points="${q.map(k => pts[k].join(',')).join(' ')}" fill="${c}" opacity="${o}"/>`
    return tri(['a', 'b', 'm'], p[2]) + tri(['b', 'c', 'm'], p[3], 0.95) + tri(['c', 'd', 'm'], p[2], 0.8) + tri(['a', 'm', 'e'], p[1]) + tri(['m', 'd', 'e'], p[0], 0.9) + `<polyline points="${['a', 'b', 'c', 'd', 'e', 'a'].map(k => pts[k].join(',')).join(' ')}" fill="none" stroke="${p[3]}" stroke-width="3" stroke-linejoin="round" opacity="0.7"/>`
  },
  // rotating petals
  bloom(p, r) {
    const n = 6 + Math.floor(r() * 5), len = 70 + r() * 20, wd = 22 + r() * 10, rot = r() * 60
    let s = ''
    for (let i = 0; i < n; i++) s += `<ellipse cx="128" cy="${128 - len / 2}" rx="${wd}" ry="${len / 2}" fill="${i % 2 ? p[2] : p[3]}" opacity="0.85" transform="rotate(${rot + (360 / n) * i} 128 128)"/>`
    return s + `<circle cx="128" cy="128" r="${18 + r() * 8}" fill="${p[0]}"/><circle cx="128" cy="128" r="${8 + r() * 4}" fill="${p[3]}"/>`
  },
  // bauhaus shapes on a 2x2 grid
  bauhaus(p, r) {
    let s = ''
    const cols = [p[1], p[2], p[3], p[0]]
    for (let i = 0; i < 4; i++) {
      const x = (i % 2) * 128, y = Math.floor(i / 2) * 128, c = cols[(i + Math.floor(r() * 4)) % 4], k = Math.floor(r() * 4)
      if (k === 0) s += `<circle cx="${x + 64}" cy="${y + 64}" r="52" fill="${c}"/>`
      else if (k === 1) { const cx = x + (r() > 0.5 ? 0 : 128), cy = y + (r() > 0.5 ? 0 : 128); s += `<clipPath id="q${i}${x}${y}"><rect x="${x}" y="${y}" width="128" height="128"/></clipPath><circle cx="${cx}" cy="${cy}" r="128" fill="${c}" clip-path="url(#q${i}${x}${y})"/>` }
      else if (k === 2) s += `<rect x="${x + 22}" y="${y + 22}" width="84" height="84" rx="18" fill="${c}"/>`
      else s += `<polygon points="${x + 64},${y + 14} ${x + 116},${y + 112} ${x + 12},${y + 112}" fill="${c}"/>`
    }
    return s
  },
  // aurora ribbons over stars
  aurora(p, r) {
    let s = ''
    for (let i = 0; i < 26; i++) s += `<circle cx="${r() * 256}" cy="${r() * 256}" r="${0.8 + r() * 1.8}" fill="#fff" opacity="${0.3 + r() * 0.6}"/>`
    for (let i = 0; i < 3; i++) {
      const y = 70 + i * 40 + r() * 20
      s += `<path d="M-10 ${y} C 60 ${y - 60 + r() * 40}, 150 ${y + 50 - r() * 40}, 266 ${y - 20 + r() * 30}" fill="none" stroke="${i === 1 ? p[3] : p[2]}" stroke-width="${22 + r() * 14}" stroke-linecap="round" opacity="${0.35 + r() * 0.3}"/>`
    }
    return s + `<path d="M0 220 Q128 ${190 + r() * 20} 256 220 L256 256 L0 256 Z" fill="${p[0]}"/>`
  },
  // small friendly creatures: round, cat ears, bunny ears or antenna
  critter(p, r) {
    const kind = Math.floor(r() * 4), cx = 128, cy = 146, rad = 70 + r() * 8
    let ears = ''
    if (kind === 1) ears = `<polygon points="${cx - 60},${cy - 30} ${cx - 50},${cy - 100} ${cx - 10},${cy - 62}" fill="${p[2]}"/><polygon points="${cx + 60},${cy - 30} ${cx + 50},${cy - 100} ${cx + 10},${cy - 62}" fill="${p[2]}"/>`
    if (kind === 2) ears = `<ellipse cx="${cx - 28}" cy="${cy - 92}" rx="16" ry="44" fill="${p[2]}"/><ellipse cx="${cx + 28}" cy="${cy - 92}" rx="16" ry="44" fill="${p[2]}"/><ellipse cx="${cx - 28}" cy="${cy - 92}" rx="7" ry="30" fill="${p[3]}" opacity="0.6"/><ellipse cx="${cx + 28}" cy="${cy - 92}" rx="7" ry="30" fill="${p[3]}" opacity="0.6"/>`
    if (kind === 3) ears = `<line x1="${cx}" y1="${cy - rad}" x2="${cx + 14}" y2="${cy - rad - 34}" stroke="${p[3]}" stroke-width="6" stroke-linecap="round"/><circle cx="${cx + 14}" cy="${cy - rad - 38}" r="10" fill="${p[3]}"/>`
    const eye = 9 + r() * 5, gap = 24 + r() * 8, ey = cy - 8
    const smile = r() > 0.5 ? `<path d="M${cx - 16} ${cy + 22} Q${cx} ${cy + 36} ${cx + 16} ${cy + 22}" fill="none" stroke="${p[0]}" stroke-width="6" stroke-linecap="round"/>` : `<ellipse cx="${cx}" cy="${cy + 26}" rx="9" ry="7" fill="${p[0]}"/>`
    return `${ears}<circle cx="${cx}" cy="${cy}" r="${rad}" fill="${p[2]}"/><ellipse cx="${cx}" cy="${cy + 30}" rx="${rad * 0.62}" ry="${rad * 0.42}" fill="${p[3]}" opacity="0.35"/><circle cx="${cx - gap}" cy="${ey}" r="${eye}" fill="${p[0]}"/><circle cx="${cx + gap}" cy="${ey}" r="${eye}" fill="${p[0]}"/><circle cx="${cx - gap + 3}" cy="${ey - 3}" r="${eye / 3}" fill="#fff"/><circle cx="${cx + gap + 3}" cy="${ey - 3}" r="${eye / 3}" fill="#fff"/><circle cx="${cx - gap - 16}" cy="${cy + 16}" r="8" fill="${p[3]}" opacity="0.5"/><circle cx="${cx + gap + 16}" cy="${cy + 16}" r="8" fill="${p[3]}" opacity="0.5"/>${smile}`
  },
}

const names = Object.keys(STYLES)
const list = []
let n = 0
for (const style of names) {
  PALETTES.forEach((pal, i) => {
    n++
    const id = 'a' + String(n).padStart(3, '0')
    const svg = wrap(id, pal, STYLES[style](pal, rng(n * 7919 + i)))
    writeFileSync(join(OUT, id + '.svg'), svg)
    list.push({ id, style })
  })
}
writeFileSync(join(OUT, 'index.json'), JSON.stringify(list))
console.log(`${list.length} pictures in ${OUT}`)
