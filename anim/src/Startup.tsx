import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig, Easing } from 'remotion'

// Obsidian shard: six facets fly in from depth, lock together, catch a sweep of light, then the name resolves letter by letter.
type P = [number, number]
const A: P = [60, 8], B: P = [100, 44], C: P = [60, 112], D: P = [20, 44], E: P = [42, 44], F: P = [78, 44]
const FACES: { pts: P[]; from: [number, number, number]; shade: [string, string]; delay: number }[] = [
  { pts: [A, D, E], from: [-520, -380, -38], shade: ['#2a3566', '#10152e'], delay: 0 },
  { pts: [A, E, F], from: [40, -620, 12], shade: ['#4c5fb0', '#1c2552'], delay: 2 },
  { pts: [A, F, B], from: [540, -340, 34], shade: ['#34428a', '#121838'], delay: 4 },
  { pts: [D, E, C], from: [-640, 300, 26], shade: ['#1b2248', '#090c1c'], delay: 6 },
  { pts: [E, F, C], from: [30, 680, -20], shade: ['#2b376f', '#0d1226'], delay: 8 },
  { pts: [F, B, C], from: [620, 360, -30], shade: ['#222b5c', '#0a0e20'], delay: 10 },
]
const rnd = (n: number) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x) }
const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const
const ease = Easing.bezier(0.16, 1, 0.3, 1)

export const Startup = ({ speed }: { speed: number }) => {
  const frame = useCurrentFrame()
  const { fps, durationInFrames: D } = useVideoConfig()
  const p = frame / D
  const k = 1 / speed // frames scale: calm=1, fast=0.5 handled by D itself, so work in progress units
  const f = p * 120 // timeline measured in "calm frames"

  const sweep = interpolate(f, [58, 84], [-0.4, 1.4], { ...clamp, easing: Easing.inOut(Easing.cubic) })
  const flash = interpolate(f, [52, 58, 70], [0, 1, 0], clamp)
  const ring = interpolate(f, [50, 96], [0, 1], { ...clamp, easing: ease })
  const push = interpolate(f, [0, 120], [1, 1.07])
  const out = interpolate(f, [108, 120], [1, 0], clamp)
  const glow = interpolate(f, [20, 60, 120], [0, 1, 0.7], clamp)

  const motes = Array.from({ length: 70 }, (_, i) => {
    const x = rnd(i + 1) * 1920, y0 = 120 + rnd(i + 50) * 900, sp = (0.3 + rnd(i + 90)) * 60
    const y = (((y0 - (f / 30) * sp) % 1080) + 1080) % 1080
    const o = (0.12 + rnd(i + 7) * 0.55) * interpolate(f, [0, 25, 105, 120], [0, 1, 1, 0], clamp)
    return <circle key={i} cx={x + Math.sin(f / 22 + i) * 18} cy={y} r={0.8 + rnd(i + 3) * 2.2} fill={i % 5 === 0 ? '#9fb4ff' : '#dfe7ff'} opacity={o} />
  })

  const word = 'OBSYDYN'.split('')
  return (
    <AbsoluteFill style={{ background: '#04050a', opacity: out, fontFamily: 'Inter, system-ui, sans-serif', overflow: 'hidden' }}>
      <AbsoluteFill style={{ transform: `scale(${push})` }}>
        <div style={{ position: 'absolute', width: 1500, height: 1500, left: 210, top: -210, borderRadius: '50%', background: 'radial-gradient(#2a3a9a66, transparent 62%)', opacity: glow, transform: `translate(${Math.sin(f / 40) * 60}px, ${Math.cos(f / 50) * 40}px)` }} />
        <div style={{ position: 'absolute', width: 900, height: 900, left: 1100, top: 380, borderRadius: '50%', background: 'radial-gradient(#7c3aed40, transparent 65%)', opacity: glow * 0.8, transform: `translate(${Math.cos(f / 35) * 80}px, 0)` }} />
        <svg width="1920" height="1080" style={{ position: 'absolute', inset: 0 }}>{motes}</svg>

        <svg width="1920" height="1080" viewBox="0 0 1920 1080" style={{ position: 'absolute', inset: 0 }}>
          <defs>
            <clipPath id="shard"><path d="M60 8 100 44 60 112 20 44z" /></clipPath>
            <linearGradient id="sw" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#fff" stopOpacity="0" /><stop offset=".5" stopColor="#fff" stopOpacity=".9" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient>
            {FACES.map((fc, i) => <linearGradient key={i} id={`g${i}`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={fc.shade[0]} /><stop offset="1" stopColor={fc.shade[1]} /></linearGradient>)}
          </defs>
          <g transform={`translate(960 430) scale(3.1) translate(-60 -60)`}>
            {FACES.map((fc, i) => {
              const s = spring({ frame: f - 6 - fc.delay, fps: 30, config: { damping: 18, stiffness: 70, mass: 1.2 } })
              const t = 1 - s
              const dx = fc.from[0] * t / 3.1, dy = fc.from[1] * t / 3.1
              const cx = (fc.pts[0][0] + fc.pts[1][0] + fc.pts[2][0]) / 3, cy = (fc.pts[0][1] + fc.pts[1][1] + fc.pts[2][1]) / 3
              const o = interpolate(f, [4 + fc.delay, 18 + fc.delay], [0, 1], clamp)
              return (
                <g key={i} opacity={o} transform={`translate(${dx} ${dy}) rotate(${fc.from[2] * t} ${cx} ${cy}) translate(${cx} ${cy}) scale(${1 + t * 0.5}) translate(${-cx} ${-cy})`}>
                  <polygon points={fc.pts.map(q => q.join(',')).join(' ')} fill={`url(#g${i})`} stroke="#cfdcff" strokeWidth="0.9" strokeLinejoin="round" strokeOpacity={0.35 + 0.5 * s} />
                </g>
              )
            })}
            <g clipPath="url(#shard)" style={{ mixBlendMode: 'screen' }}>
              <rect x={-60 + sweep * 220} y={-10} width={38} height={140} fill="url(#sw)" transform="skewX(-20)" opacity={0.85} />
              <rect x="0" y="0" width="120" height="120" fill="#bcd0ff" opacity={flash * 0.22} />
            </g>
            <path d="M60 8 100 44 60 112 20 44z" fill="none" stroke="#e8efff" strokeWidth="1.3" strokeLinejoin="round" opacity={interpolate(f, [30, 52], [0, 1], clamp)} />
          </g>
          <circle cx="960" cy="430" r={120 + ring * 760} fill="none" stroke="#9fb4ff" strokeWidth={3 * (1 - ring)} opacity={(1 - ring) * 0.7} />
        </svg>

        <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'flex-start', paddingTop: 720 }}>
          <div style={{ display: 'flex', gap: 34 }}>
            {word.map((c, i) => {
              const a = interpolate(f, [62 + i * 3, 82 + i * 3], [0, 1], { ...clamp, easing: ease })
              return <span key={i} style={{ fontSize: 96, fontWeight: 700, letterSpacing: 0, color: '#eef2ff', opacity: a, transform: `translateY(${(1 - a) * 28}px)`, filter: `blur(${(1 - a) * 12}px)`, textShadow: `0 0 ${40 * a}px rgba(120,150,255,.55)` }}>{c}</span>
            })}
          </div>
        </AbsoluteFill>
      </AbsoluteFill>
      <AbsoluteFill style={{ background: 'radial-gradient(120% 100% at 50% 45%, transparent 55%, rgba(0,0,0,.65))' }} />
    </AbsoluteFill>
  )
}
