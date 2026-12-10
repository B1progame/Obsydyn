import React from 'react'
import { AbsoluteFill, Easing, interpolate, useCurrentFrame } from 'remotion'

// The Obsydyn gem. Ten facets fly in out of the dark and lock together, edges ignite, the stone turns and
// throws light, a mirror floor catches it, and the name resolves. Written for 120 frames, scaled by `speed`.
const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const
const out5 = Easing.bezier(0.16, 1, 0.3, 1)
const t = (f: number, a: number, b: number, from = 0, to = 1, e: (n: number) => number = out5) => interpolate(f, [a, b], [from, to], { ...clamp, easing: e })
const rnd = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x) }

type V = [number, number]
type F = { p: V[]; hue: [string, string]; from: V; rot: number; d: number; tone: number }
// The logo's nine facets (same as the app icon), in 0..100 logo space, centred on the stone.
// tone = how much light a facet catches from the top-left lamp.
const S = 4.2, CX = 50, CY = 52
const L = (pts: string): V[] => pts.split(' ').map(p => { const [x, y] = p.split(',').map(Number); return [(x - CX) * S, (y - CY) * S] as V })
const FACETS: F[] = [
  { p: L('10,40 30,22 38,40'), hue: ['#6f8dff', '#2b3fa8'], from: [-520, -260], rot: -50, d: 0, tone: 0.55 },
  { p: L('30,22 50,40 38,40'), hue: ['#b4c6ff', '#4e6dff'], from: [-260, -420], rot: -30, d: 2, tone: 0.85 },
  { p: L('30,22 70,22 50,40'), hue: ['#eef2ff', '#9fb3ff'], from: [0, -480], rot: 14, d: 4, tone: 1 },
  { p: L('70,22 62,40 50,40'), hue: ['#d9b8ff', '#7d54e8'], from: [260, -420], rot: 30, d: 6, tone: 0.7 },
  { p: L('70,22 90,40 62,40'), hue: ['#c18bff', '#5a2fc2'], from: [520, -260], rot: 50, d: 8, tone: 0.5 },
  { p: L('10,40 34,40 50,86'), hue: ['#28b6ea', '#16358f'], from: [-560, 220], rot: 40, d: 11, tone: 0.45 },
  { p: L('34,40 50,40 50,86'), hue: ['#7ad8ff', '#3b6cf0'], from: [-300, 460], rot: 22, d: 13, tone: 0.9 },
  { p: L('50,40 66,40 50,86'), hue: ['#9d8cff', '#4a35c9'], from: [300, 460], rot: -22, d: 15, tone: 0.65 },
  { p: L('66,40 90,40 50,86'), hue: ['#e08cff', '#7a2ec0'], from: [560, 220], rot: -40, d: 17, tone: 0.5 },
]
const P = (x: number, y: number) => `${((x - CX) * S).toFixed(1)} ${((y - CY) * S).toFixed(1)}`
const OUTLINE = `M${P(30, 22)}L${P(70, 22)}L${P(90, 40)}L${P(50, 86)}L${P(10, 40)}Z`
const EDGES = `${OUTLINE} M${P(10, 40)}L${P(90, 40)} M${P(30, 22)}L${P(38, 40)} M${P(30, 22)}L${P(50, 40)}L${P(70, 22)} M${P(70, 22)}L${P(62, 40)} M${P(34, 40)}L${P(50, 86)}L${P(66, 40)} M${P(50, 40)}L${P(50, 86)}`
const TIP = (86 - CY) * S // lowest point of the stone
const TOP = (22 - CY) * S
const LETTERS = 'OBSYDYN'.split('')
const POS = (f: F, i: number) => [f.p.reduce((s, v) => s + v[0], 0) / f.p.length, f.p.reduce((s, v) => s + v[1], 0) / f.p.length] as V

export const Startup: React.FC<{ speed?: number }> = ({ speed = 1 }) => {
  const frame = useCurrentFrame()
  const f = frame * speed
  const fade = t(f, 106, 120, 0, 1, Easing.linear)
  const lock = t(f, 38, 54)
  const flash = Math.max(0, 1 - Math.abs(f - 50) / 6)
  const turn = t(f, 52, 104, 0, 1, Easing.inOut(Easing.cubic))
  const bob = Math.sin(f / 15) * 5 * t(f, 40, 60)
  const rotY = (1 - t(f, 18, 54)) * 78 + Math.sin(turn * Math.PI * 2) * 10 * Math.sin(turn * Math.PI)
  const zoom = 1 + t(f, 0, 120, 0, 0.07, Easing.linear)
  const gy = 340 // diamond centre line

  const aurora: [string, number, number, number, number, number][] = [
    ['#3b6bff', 700, 470, 600, 80, -40], ['#8b5cf6', 1200, 520, 540, -70, 30], ['#ec4899', 960, 740, 460, 30, -60], ['#22d3ee', 860, 340, 360, -30, 40],
  ]

  return (
    <AbsoluteFill style={{ background: '#02030a', overflow: 'hidden', fontFamily: "'Inter', 'Segoe UI Variable', 'Segoe UI', system-ui, sans-serif" }}>
      <AbsoluteFill style={{ opacity: 1 - fade, transform: `scale(${1 + fade * 0.04})` }}>
        {/* aurora */}
        {aurora.map(([c, x, y, r, dx, dy], k) => {
          const p = t(f, 8, 112, 0, 1, Easing.linear)
          return <div key={k} style={{ position: 'absolute', left: x - r / 2 + dx * p, top: y - r / 2 + dy * p, width: r, height: r, borderRadius: '50%', background: c, filter: 'blur(140px)', opacity: t(f, 6 + k * 4, 46 + k * 4) * (0.5 + 0.08 * k) }} />
        })}

        {/* slow god rays behind the stone */}
        <div style={{ position: 'absolute', left: 960 - 900, top: gy - 900, width: 1800, height: 1800, opacity: 0.4 * t(f, 40, 70) * (1 - t(f, 96, 110)), mixBlendMode: 'screen', background: 'repeating-conic-gradient(from 0deg at 50% 50%, rgba(160,190,255,0.0) 0deg, rgba(160,190,255,0.22) 5deg, rgba(160,190,255,0) 11deg, rgba(220,170,255,0) 20deg)', transform: `rotate(${f * 0.22}deg)`, WebkitMaskImage: 'radial-gradient(closest-side, #000 8%, transparent 62%)', maskImage: 'radial-gradient(closest-side, #000 8%, transparent 62%)' }} />

        {/* depth-of-field dust */}
        <svg width="1920" height="1080" style={{ position: 'absolute', inset: 0 }}>
          <defs>{[0, 1, 2].map(b => <filter key={b} id={`dof${b}`}><feGaussianBlur stdDeviation={b * 2.2} /></filter>)}</defs>
          {Array.from({ length: 70 }, (_, i) => {
            const layer = i % 3, r = (1.2 + rnd(i + 7) * 2.2) * (1 + layer * 1.4)
            const x = (rnd(i) * 1920 + Math.sin(f / 40 + i) * 14 * (layer + 1)) % 1920
            const y = (rnd(i + 90) * 1080 - f * (0.35 + rnd(i + 3) * 1.1) * (1 + layer * 0.7) * 1.2 + 2160) % 1080
            return <circle key={i} cx={x} cy={y} r={r} filter={`url(#dof${layer})`} fill={layer === 2 ? '#bcd0ff' : '#e6edff'} opacity={(0.12 + rnd(i + 5) * 0.4) * t(f, 4, 30) * (layer === 2 ? 0.55 : 1)} />
          })}
        </svg>

        {/* core glow */}
        <div style={{ position: 'absolute', left: 960 - 560, top: gy - 560, width: 1120, height: 1120, borderRadius: '50%', background: 'radial-gradient(closest-side, rgba(140,165,255,0.62), rgba(170,100,240,0.2) 52%, transparent)', opacity: 0.22 * t(f, 8, 40) + flash * 0.75 + 0.22 * t(f, 56, 100) }} />

        {/* the gem */}
        <div style={{ position: 'absolute', left: 0, top: 0, width: 1920, height: 1080, perspective: 1500 }}>
          <svg width="1920" height="1080" style={{ transform: `rotateY(${rotY}deg) scale(${zoom * 1.5})`, transformOrigin: `960px ${gy}px`, overflow: 'visible' }}>
            <defs>
              {FACETS.map((fc, i) => (
                <linearGradient key={i} id={`g${i}`} x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor={fc.hue[0]} /><stop offset="1" stopColor={fc.hue[1]} />
                </linearGradient>
              ))}
              <filter id="soft"><feGaussianBlur stdDeviation="10" /></filter>
              <filter id="soft2"><feGaussianBlur stdDeviation="3" /></filter>
              <linearGradient id="mir" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity="0.7" /><stop offset="0.75" stopColor="#fff" stopOpacity="0" /></linearGradient>
              <mask id="mirm" maskUnits="userSpaceOnUse" x="0" y="0" width="1920" height="1080"><rect x="0" y={gy + TIP + 34} width="1920" height={(TIP - TOP) * 0.6} fill="url(#mir)" /></mask>
              <linearGradient id="floor" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#9fb4ff" stopOpacity="0" /><stop offset="0.5" stopColor="#dfe6ff" /><stop offset="1" stopColor="#e3a8ff" stopOpacity="0" /></linearGradient>
              <linearGradient id="rim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff" /><stop offset="0.45" stopColor="#bcd0ff" /><stop offset="1" stopColor="#f0b4ff" /></linearGradient>
            </defs>

            {/* mirror floor */}
            <g mask="url(#mirm)" opacity={0.42 * t(f, 44, 70)}>
              <g transform={`translate(960 ${gy + 2 * TIP + 34 + bob}) scale(1 -1)`} style={{ filter: 'blur(1.5px)' }}>
                {FACETS.map((fc, i) => <polygon key={i} points={fc.p.map(v => v.join(',')).join(' ')} fill={`url(#g${i})`} />)}
                <path d={EDGES} fill="none" stroke="#fff" strokeOpacity={0.4} strokeWidth={1.2} />
              </g>
            </g>
            {/* the floor line where stone and reflection meet */}
            <rect x={960 - 420} y={gy + TIP + 33} width="840" height="1.5" fill="url(#floor)" opacity={0.7 * t(f, 44, 76)} />
            <ellipse cx="960" cy={gy + TIP + 34} rx={200 * t(f, 40, 72)} ry="12" fill="#8aa4ff" opacity={0.28 * t(f, 40, 72)} filter="url(#soft)" />

            <g transform={`translate(960 ${gy + bob})`}>
              {FACETS.map((fc, i) => {
                const p = t(f, 4 + fc.d, 38 + fc.d * 0.5)
                const [gx, gyy] = POS(fc, i)
                const ox = (1 - p) * fc.from[0], oy = (1 - p) * fc.from[1]
                // sparkle: each facet flashes as the stone turns
                const sp = Math.pow(Math.max(0, Math.sin(turn * Math.PI * 3.2 + i * 1.37)), 7) * t(f, 56, 66)
                const sweep = Math.max(0, 1 - Math.abs((gx + gyy * 0.5) / 300 - (t(f, 58, 92, -1.2, 1.2, Easing.inOut(Easing.cubic)))) / 0.34) * 0.7
                const pts = fc.p.map(v => v.join(',')).join(' ')
                return (
                  <g key={i} transform={`translate(${ox} ${oy}) translate(${gx} ${gyy}) rotate(${(1 - p) * fc.rot}) scale(${0.5 + 0.5 * p}) translate(${-gx} ${-gyy})`} opacity={Math.min(1, p * 2.4)} style={{ filter: p < 0.98 ? `blur(${(1 - p) * 10}px)` : undefined }}>
                    <polygon points={pts} fill={`url(#g${i})`} />
                    <polygon points={pts} fill="#fff" opacity={0.08 * fc.tone + sweep * 0.8 * fc.tone + sp * 0.75 + flash * 0.5} />
                    <polygon points={pts} fill="none" stroke="#fff" strokeOpacity={0.35} strokeWidth="1.2" strokeLinejoin="round" />
                  </g>
                )
              })}
              {/* edge ignition */}
              <path d={EDGES} pathLength={1} fill="none" stroke="url(#rim)" strokeWidth={2.4} strokeLinejoin="round" strokeLinecap="round" strokeDasharray="1" strokeDashoffset={1 - t(f, 34, 60)} opacity={0.95 * t(f, 34, 44)} />
              <path d={OUTLINE} fill="none" stroke="#cfe0ff" strokeWidth={16} opacity={flash * 0.55 + 0.12 * t(f, 60, 80)} filter="url(#soft)" />
              <path d={OUTLINE} fill="none" stroke="#fff" strokeWidth={3} opacity={flash * 0.9} filter="url(#soft2)" />
              {/* table glint + anamorphic streak */}
              <g transform={`translate(${P(36, 25)})`} opacity={Math.max(0, Math.sin(Math.PI * t(f, 60, 88)))}>
                <rect x="-420" y="-1.6" width="840" height="3.2" fill="url(#rim)" opacity="0.8" style={{ filter: 'blur(1.4px)' }} />
                <rect x="-1.6" y="-80" width="3.2" height="160" fill="#fff" />
                <circle r="11" fill="#fff" />
                <circle r="34" fill="#9bb4ff" opacity="0.45" filter="url(#soft2)" />
              </g>
            </g>
          </svg>
        </div>

        {/* name */}
        <div style={{ position: 'absolute', left: 0, right: 0, top: 830, display: 'flex', justifyContent: 'center', gap: `${0.16 + 0.42 * (1 - out5(t(f, 62, 110)))}em`, fontSize: 92, fontWeight: 600 }}>
          {LETTERS.map((ch, i) => {
            const p = t(f, 66 + i * 2.6, 90 + i * 2.6)
            // a light sweep brightens each letter as it passes; plain colour, no background-clip (it renders as boxes in video)
            const sh = t(f, 80, 108, -0.2, 1.2, Easing.inOut(Easing.cubic))
            const hit = Math.max(0, 1 - Math.abs(i / (LETTERS.length - 1) - sh) / 0.22)
            const mix = (a: number, b: number) => Math.round(a + (b - a) * hit)
            return (
              <span key={i} style={{ opacity: p, filter: p < 0.995 ? `blur(${(1 - p) * 18}px)` : undefined, transform: `translateY(${(1 - p) * 34}px)`, color: `rgb(${mix(232, 255)}, ${mix(238, 255)}, 255)`, textShadow: `0 0 ${14 + hit * 30}px rgba(150, 175, 255, ${0.25 + hit * 0.6})` }}>{ch}</span>
            )
          })}
        </div>
      </AbsoluteFill>

      {/* anamorphic flash across the frame */}
      <div style={{ position: 'absolute', left: 0, right: 0, top: gy - 2, height: 4, background: 'linear-gradient(90deg, transparent, rgba(190,210,255,0.9) 50%, transparent)', opacity: flash * 0.8, filter: 'blur(3px)' }} />

      {/* film grain keeps the gradients smooth and gives the picture tooth */}
      <svg width="1920" height="1080" style={{ position: 'absolute', inset: 0, mixBlendMode: 'overlay', opacity: 0.16, pointerEvents: 'none' }}>
        <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed={frame % 24} stitchTiles="stitch" /><feColorMatrix values="0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 0 0.5  0 0 0 1.6 -0.3" /></filter>
        <rect width="1920" height="1080" filter="url(#grain)" />
      </svg>
      <AbsoluteFill style={{ background: 'radial-gradient(ellipse at center, transparent 42%, rgba(0,0,0,0.72) 100%)' }} />
    </AbsoluteFill>
  )
}
