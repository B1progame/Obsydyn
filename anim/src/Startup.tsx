import React from 'react'
import { AbsoluteFill, Easing, interpolate, useCurrentFrame } from 'remotion'

// Light, glass and type. A line of light opens into an aurora, a glass ring settles, the name arrives.
// All timings are written for the calm 120 frame clip and scaled by `speed` for the fast one.
const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const
const ease = Easing.bezier(0.22, 1, 0.36, 1)
const t = (f: number, a: number, b: number, from = 0, to = 1, e = ease) => interpolate(f, [a, b], [from, to], { ...clamp, easing: e })

const LETTERS = 'OBSYDYN'.split('')

export const Startup: React.FC<{ speed?: number }> = ({ speed = 1 }) => {
  const f = useCurrentFrame() * speed
  const out = t(f, 104, 120)
  const aur = t(f, 12, 56) * (1 - out)
  const ringIn = t(f, 24, 62)
  const sweep = t(f, 68, 100, -0.3, 1.3, Easing.inOut(Easing.cubic))

  const blobs = [
    { c: '#3b6bff', x: 760, y: 470, r: 520, dx: 90, dy: -40 },
    { c: '#8b5cf6', x: 1180, y: 520, r: 460, dx: -80, dy: 30 },
    { c: '#ec4899', x: 960, y: 640, r: 380, dx: 40, dy: -70 },
    { c: '#22d3ee', x: 900, y: 380, r: 320, dx: -30, dy: 50 },
  ]

  return (
    <AbsoluteFill style={{ background: '#04050a', overflow: 'hidden', fontFamily: "'Inter', 'Segoe UI Variable', 'Segoe UI', system-ui, sans-serif" }}>
      <AbsoluteFill style={{ opacity: 1 - out * 0.98, transform: `scale(${1 + out * 0.05})` }}>
        {blobs.map((b, i) => {
          const p = t(f, 10 + i * 4, 110, 0, 1, Easing.linear)
          return (
            <div key={i} style={{ position: 'absolute', left: b.x - b.r / 2 + b.dx * p, top: b.y - b.r / 2 + b.dy * p, width: b.r, height: b.r, borderRadius: '50%', background: b.c, filter: 'blur(120px)', opacity: aur * (0.5 + 0.1 * i) * t(f, 10 + i * 4, 40 + i * 4) }} />
          )
        })}

        {/* the line of light */}
        <div style={{ position: 'absolute', left: 960 - 700 * t(f, 2, 26), top: 440, width: 1400 * t(f, 2, 26), height: 2, borderRadius: 2, background: 'linear-gradient(90deg, transparent, #fff 30%, #fff 70%, transparent)', boxShadow: '0 0 30px 8px rgba(160,190,255,0.7)', opacity: t(f, 0, 6) * (1 - t(f, 30, 52)), transform: `scaleY(${1 + t(f, 24, 40) * 6})` }} />

        {/* glass ring */}
        <svg width="1920" height="1080" style={{ position: 'absolute', inset: 0, opacity: ringIn, filter: `blur(${(1 - ringIn) * 16}px)` }}>
          <defs>
            <linearGradient id="rg" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#ffffff" stopOpacity="0.95" />
              <stop offset="0.35" stopColor="#bcd0ff" stopOpacity="0.25" />
              <stop offset="0.7" stopColor="#ffffff" stopOpacity="0.08" />
              <stop offset="1" stopColor="#ffd0ee" stopOpacity="0.7" />
            </linearGradient>
            <radialGradient id="rf" cx="0.35" cy="0.3" r="0.9">
              <stop offset="0" stopColor="#ffffff" stopOpacity="0.16" />
              <stop offset="1" stopColor="#ffffff" stopOpacity="0.02" />
            </radialGradient>
          </defs>
          <g transform={`translate(960 440) scale(${0.72 + 0.28 * ringIn}) rotate(${(1 - ringIn) * -40})`}>
            <circle r="150" fill="url(#rf)" />
            <circle r="150" fill="none" stroke="url(#rg)" strokeWidth="9" />
            <circle r="132" fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="1.5" />
            <circle r="150" fill="none" stroke="#fff" strokeOpacity={0.35 * (1 - t(f, 70, 100))} strokeWidth="26" style={{ filter: 'blur(22px)' }} />
          </g>
        </svg>

        {/* name */}
        <div style={{ position: 'absolute', left: 0, right: 0, top: 690, display: 'flex', justifyContent: 'center', gap: `${0.16 + 0.34 * (1 - ease(t(f, 40, 96)))}em`, fontSize: 88, fontWeight: 600, color: 'transparent' }}>
          {LETTERS.map((ch, i) => {
            const p = t(f, 44 + i * 3.2, 70 + i * 3.2)
            return (
              <span key={i} style={{ opacity: p, filter: `blur(${(1 - p) * 18}px)`, transform: `translateY(${(1 - p) * 26}px)`, background: `linear-gradient(105deg, #aab8ff ${sweep * 100 - 30}%, #ffffff ${sweep * 100}%, #aab8ff ${sweep * 100 + 30}%)`, WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent', textShadow: 'none' }}>{ch}</span>
            )
          })}
        </div>
        <div style={{ position: 'absolute', left: 0, right: 0, top: 820, textAlign: 'center', fontSize: 24, letterSpacing: '0.5em', paddingLeft: '0.5em', color: 'rgba(200,215,255,0.6)', opacity: t(f, 80, 98) }}>LAUNCHER</div>
      </AbsoluteFill>
      <AbsoluteFill style={{ background: 'radial-gradient(ellipse at center, transparent 40%, rgba(0,0,0,0.65) 100%)' }} />
    </AbsoluteFill>
  )
}
