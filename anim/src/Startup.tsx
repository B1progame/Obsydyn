import React, { useLayoutEffect, useRef, useState } from 'react'
import { AbsoluteFill, continueRender, delayRender, Easing, interpolate, staticFile, useCurrentFrame } from 'remotion'
import { drawDust } from './dust'
import { makeGem } from './gem'

// The start video: the crystal from gem.ts, its dust, a soft bloom, and the name. Written for 120 frames, scaled by `speed`.
const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const
const t = (f: number, a: number, b: number, e: (n: number) => number = Easing.bezier(0.16, 1, 0.3, 1)) => interpolate(f, [a, b], [0, 1], { ...clamp, easing: e })
const W = 2560, H = 1440

const font = delayRender('Inter')
const face = new FontFace('Inter', `url(${staticFile('inter.woff2')})`, { weight: '100 900' })
face.load().then(() => { document.fonts.add(face); continueRender(font) })

export const Startup: React.FC<{ speed?: number }> = ({ speed = 1 }) => {
  const f = useCurrentFrame() * speed
  const gem = useRef<HTMLCanvasElement>(null), dust = useRef<HTMLCanvasElement>(null), bloom = useRef<HTMLCanvasElement>(null)
  const draw = useRef<ReturnType<typeof makeGem> | null>(null)
  const [wait] = useState(() => delayRender('gem'))
  useLayoutEffect(() => {
    draw.current ??= makeGem(gem.current!)
    draw.current(f, speed)
    drawDust(dust.current!, f, speed)
    // bloom: only what is bright, softened and laid over the picture as light
    const c = bloom.current!.getContext('2d')!
    c.globalCompositeOperation = 'copy'; c.filter = 'brightness(0.58) contrast(2.8) blur(9px)'
    c.drawImage(gem.current!, 0, 0, 640, 360)
    continueRender(wait)
  }, [f, speed, wait])

  const fade = t(f, 107, 120, Easing.inOut(Easing.cubic))
  return (
    <AbsoluteFill style={{ background: '#010206', overflow: 'hidden' }}>
      <canvas ref={gem} width={W} height={H} style={{ position: 'absolute', inset: 0, width: 1920, height: 1080 }} />
      <canvas ref={dust} width={W} height={H} style={{ position: 'absolute', inset: 0, width: 1920, height: 1080, mixBlendMode: 'screen' }} />
      <canvas ref={bloom} width={640} height={360} style={{ position: 'absolute', inset: 0, width: 1920, height: 1080, mixBlendMode: 'screen', opacity: 0.24 }} />
      <div style={{ position: 'absolute', left: 0, right: 0, top: 832, display: 'flex', justifyContent: 'center', fontFamily: 'Inter', fontSize: 78, fontWeight: 560, lineHeight: 1, opacity: 1 - fade }}>
        {'OBSYDYN'.split('').map((ch, i) => {
          // out of the middle, where the stone stands, to both sides
          const d = 66 + Math.abs(i - 3) * 3.2, p = t(f, d, d + 26)
          const x = (i - 3) * -26 * (1 - t(f, 62, 106))
          return <span key={i} style={{ width: 74, textAlign: 'center', opacity: t(f, d, d + 16, Easing.linear), filter: p < 0.99 ? `blur(${(1 - p) * 12}px)` : undefined, transform: `translate(${x}px, ${(1 - p) * 16}px)`, color: '#eef1fc' }}>{ch}</span>
        })}
      </div>
    </AbsoluteFill>
  )
}
