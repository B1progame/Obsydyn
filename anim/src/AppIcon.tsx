import React from 'react'
import { AbsoluteFill } from 'remotion'

// App icon: the Obsydyn gem on a deep squircle with an aurora glow. Rendered once to a 1024 PNG.
const F: [string, string, string][] = [
  ['10,40 30,22 38,40', '#6f8dff', '#2b3fa8'], ['30,22 50,40 38,40', '#b4c6ff', '#4e6dff'], ['30,22 70,22 50,40', '#eef2ff', '#9fb3ff'],
  ['70,22 62,40 50,40', '#d9b8ff', '#7d54e8'], ['70,22 90,40 62,40', '#c18bff', '#5a2fc2'],
  ['10,40 34,40 50,86', '#28b6ea', '#16358f'], ['34,40 50,40 50,86', '#7ad8ff', '#3b6cf0'], ['50,40 66,40 50,86', '#9d8cff', '#4a35c9'], ['66,40 90,40 50,86', '#e08cff', '#7a2ec0'],
]
export const AppIcon: React.FC = () => (
  <AbsoluteFill style={{ background: 'transparent' }}>
    <div style={{ position: 'absolute', inset: 40, borderRadius: 220, overflow: 'hidden', background: 'radial-gradient(120% 100% at 30% 10%, #1b2150 0%, #0b0d1e 55%, #05060c 100%)', boxShadow: 'inset 0 2px 0 rgba(255,255,255,0.18)' }}>
      {[['#3b6bff', 220, 300, 520], ['#8b5cf6', 700, 380, 520], ['#ec4899', 520, 820, 460], ['#22d3ee', 360, 640, 360]].map(([c, x, y, r], i) => (
        <div key={i} style={{ position: 'absolute', left: (x as number) - (r as number) / 2, top: (y as number) - (r as number) / 2, width: r as number, height: r as number, borderRadius: '50%', background: c as string, filter: 'blur(110px)', opacity: 0.55 }} />
      ))}
      <svg viewBox="0 0 100 100" width={700} height={700} style={{ position: 'absolute', left: 132, top: 150, filter: 'drop-shadow(0 0 40px rgba(150,170,255,0.6)) drop-shadow(0 30px 40px rgba(0,0,0,0.5))' }}>
        <defs>{F.map((f, i) => <linearGradient key={i} id={'g' + i} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={f[1]} /><stop offset="1" stopColor={f[2]} /></linearGradient>)}</defs>
        {F.map((f, i) => <polygon key={i} points={f[0]} fill={`url(#g${i})`} />)}
        <path d="M30 22H70L90 40L50 86L10 40Z M10 40H90 M30 22L38 40L50 40L62 40L70 22 M30 22L50 40L70 22 M34 40L50 86L66 40 M50 40V86" fill="none" stroke="rgba(255,255,255,.6)" strokeWidth={0.8} strokeLinejoin="round" />
      </svg>
    </div>
  </AbsoluteFill>
)
