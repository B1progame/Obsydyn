import React from 'react'
import { AbsoluteFill, Easing, interpolate, useCurrentFrame } from 'remotion'

// The obsidian diamond. Six facets fly in and lock, edges draw on, light glides across the stone,
// it turns once, then the name resolves below. Timings are for the 120 frame clip, scaled by `speed`.
const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const
const out5 = Easing.bezier(0.16, 1, 0.3, 1)
const t = (f: number, a: number, b: number, from = 0, to = 1, e: (n: number) => number = out5) => interpolate(f, [a, b], [from, to], { ...clamp, easing: e })

type V = [number, number]
// name, points, base colours (lit side, dark side)
const FACETS: { p: V[]; a: string; b: string; from: V; rot: number; delay: number }[] = [
  { p: [[-80, -120], [80, -120], [40, -30], [-40, -30]], a: '#bcd0ff', b: '#3b6bff', from: [0, -420], rot: -18, delay: 0 },
  { p: [[-80, -120], [-40, -30], [-150, -30]], a: '#4f7dff', b: '#1b2a8f', from: [-480, -240], rot: -40, delay: 3 },
  { p: [[80, -120], [150, -30], [40, -30]], a: '#f0a8ff', b: '#8b5cf6', from: [480, -240], rot: 40, delay: 5 },
  { p: [[-150, -30], [-40, -30], [0, 170]], a: '#2fb7e8', b: '#1d3fa8', from: [-520, 200], rot: 35, delay: 8 },
  { p: [[150, -30], [40, -30], [0, 170]], a: '#c07cf5', b: '#6a2fc4', from: [520, 200], rot: -35, delay: 10 },
  { p: [[-40, -30], [40, -30], [0, 170]], a: '#7ea0ff', b: '#4b34c8', from: [0, 520], rot: 22, delay: 13 },
]
const cx = (p: V[]) => p.reduce((s, v) => s + v[0], 0) / p.length
const cy = (p: V[]) => p.reduce((s, v) => s + v[1], 0) / p.length
const EDGES = 'M-80 -120H80L150 -30L0 170L-150 -30Z M-150 -30H150 M-40 -30L0 170L40 -30 M-80 -120L-40 -30 M80 -120L40 -30'
const LETTERS = 'OBSYDYN'.split('')
const rnd = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x) }

export const Startup: React.FC<{ speed?: number }> = ({ speed = 1 }) => {
  const f = useCurrentFrame() * speed
  const fade = t(f, 106, 120, 0, 1, Easing.linear)
  const lockT = t(f, 40, 52, 0, 1, Easing.linear)
  const flash = Math.max(0, 1 - Math.abs(f - 48) / 7)
  const sweepP = t(f, 58, 90, -0.4, 1.4, Easing.inOut(Easing.cubic))
  const turn = t(f, 52, 100, 1, 0, Easing.inOut(Easing.cubic))
  const bob = Math.sin(f / 16) * 6 * t(f, 40, 60)
  const rotY = (1 - Math.min(1, t(f, 20, 52))) * 70 + Math.sin(turn * Math.PI * 2) * 14 * (turn > 0 && turn < 1 ? 1 : 0)
  const scale = 1 + t(f, 0, 120, 0, 0.06, Easing.linear)

  return (
    <AbsoluteFill style={{ background: '#03040a', overflow: 'hidden', fontFamily: "'Inter', 'Segoe UI Variable', 'Segoe UI', system-ui, sans-serif" }}>
      <AbsoluteFill style={{ opacity: 1 - fade, transform: `scale(${1 + fade * 0.04})` }}>
        {/* glow behind the stone */}
        <div style={{ position: 'absolute', left: 960 - 520, top: 510 - 520, width: 1040, height: 1040, borderRadius: '50%', background: 'radial-gradient(closest-side, rgba(120,150,255,0.6), rgba(170,100,240,0.22) 55%, transparent)', opacity: 0.25 * t(f, 8, 40) + flash * 0.7 + 0.2 * t(f, 56, 100) }} />

        {[['#3b6bff',700,470,560,80,-40],['#8b5cf6',1200,520,500,-70,30],['#ec4899',960,700,420,30,-60],['#22d3ee',880,360,340,-30,40]].map(([c,x,y,r,dx,dy],k)=>{
          const p = t(f, 8, 112, 0, 1, Easing.linear), a = t(f, 6 + k * 4, 44 + k * 4) * (1 - fade) * (0.5 + 0.08 * k)
          return <div key={'au'+k} style={{ position: 'absolute', left: (x as number) - (r as number) / 2 + (dx as number) * p, top: (y as number) - (r as number) / 2 + (dy as number) * p, width: r as number, height: r as number, borderRadius: '50%', background: c as string, filter: 'blur(130px)', opacity: a }} />
        })}
        {/* dust */}
        <svg width="1920" height="1080" style={{ position: 'absolute', inset: 0 }}>
          {Array.from({ length: 46 }, (_, i) => {
            const x = rnd(i) * 1920, y0 = rnd(i + 90) * 1080, r = 1 + rnd(i + 7) * 2.4
            const y = (y0 - f * (0.5 + rnd(i + 3) * 1.4) * 1.2 + 1080) % 1080
            return <circle key={i} cx={x} cy={y} r={r} fill="#cfd9ff" opacity={(0.1 + rnd(i + 5) * 0.4) * t(f, 4, 30)} />
          })}
        </svg>

        {/* the diamond */}
        <div style={{ position: 'absolute', left: 0, top: 0, width: 1920, height: 880, perspective: 1400 }}>
          <svg width="1920" height="880" style={{ transform: `rotateY(${rotY}deg) scale(${scale})`, transformOrigin: "960px 370px", overflow: 'visible' }}>
            <defs>
              {FACETS.map((fc, i) => (
                <linearGradient key={i} id={`fg${i}`} x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor={fc.a} />
                  <stop offset="1" stopColor={fc.b} />
                </linearGradient>
              ))}
              <filter id="soft"><feGaussianBlur stdDeviation="9" /></filter>
            </defs>
            <g transform={`translate(960 ${370 + bob})`}>
              {/* floor reflection */}
              <ellipse cx="0" cy="250" rx={150 * t(f, 40, 70)} ry="18" fill="#6d84ff" opacity={0.22 * t(f, 40, 70)} filter="url(#soft)" />
              {FACETS.map((fc, i) => {
                const p = t(f, 4 + fc.delay, 40 + fc.delay * 0.6)
                const ox = (1 - p) * fc.from[0], oy = (1 - p) * fc.from[1]
                const proj = (cx(fc.p) + cy(fc.p) * 0.6) / 260
                const glint = Math.max(0, 1 - Math.abs(proj - (sweepP * 2 - 1)) / 0.32) * 0.75
                const gx = cx(fc.p), gy = cy(fc.p)
                return (
                  <g key={i} transform={`translate(${ox} ${oy}) rotate(${(1 - p) * fc.rot} ${gx} ${gy}) translate(${gx} ${gy}) scale(${0.55 + 0.45 * p}) translate(${-gx} ${-gy})`} opacity={Math.min(1, p * 2.2)} style={{ filter: `blur(${(1 - p) * 8}px)` }}>
                    <polygon points={fc.p.map(v => v.join(',')).join(' ')} fill={`url(#fg${i})`} />
                    <polygon points={fc.p.map(v => v.join(',')).join(' ')} fill="#fff" opacity={glint + flash * 0.45} />
                  </g>
                )
              })}
              {/* edges */}
              <path d={EDGES} pathLength={1} fill="none" stroke="#fff" strokeWidth={2.2} strokeLinejoin="round" strokeLinecap="round" strokeDasharray="1" strokeDashoffset={1 - t(f, 36, 58)} opacity={0.9 * t(f, 36, 46)} />
              <path d="M-80 -120H80L150 -30L0 170L-150 -30Z" fill="none" stroke="#cfdcff" strokeWidth={14} opacity={flash * 0.5} filter="url(#soft)" />
              {/* flare on the crown */}
              <g transform="translate(-48 -86)" opacity={Math.max(0, Math.sin(Math.PI * t(f, 62, 86)))}>
                <rect x="-90" y="-1.5" width="180" height="3" fill="#fff" />
                <rect x="-1.5" y="-60" width="3" height="120" fill="#fff" />
                <circle r="9" fill="#fff" />
              </g>
            </g>
          </svg>
        </div>

        {/* name */}
        <div style={{ position: 'absolute', left: 0, right: 0, top: 720, display: 'flex', justifyContent: 'center', gap: `${0.14 + 0.4 * (1 - out5(t(f, 60, 108)))}em`, fontSize: 92, fontWeight: 600 }}>
          {LETTERS.map((ch, i) => {
            const p = t(f, 64 + i * 2.6, 88 + i * 2.6)
            return <span key={i} style={{ opacity: p, filter: `blur(${(1 - p) * 16}px)`, transform: `translateY(${(1 - p) * 30}px)`, color: '#e8eeff', textShadow: `0 0 ${26 * p}px rgba(120,150,255,0.6)` }}>{ch}</span>
          })}
        </div>
      </AbsoluteFill>
      <AbsoluteFill style={{ background: 'radial-gradient(ellipse at center, transparent 45%, rgba(0,0,0,0.7) 100%)' }} />
    </AbsoluteFill>
  )
}
