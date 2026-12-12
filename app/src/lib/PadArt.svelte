<script lang="ts">
  // Controller drawings for the controller test: Sony DualSense and Microsoft Xbox Wireless Controller.
  // Original vector art, top-down view. Buttons are neutral shapes, no brand logos.
  //
  // Proportions used (from the published sizes: DualSense about 160 x 66 x 106 mm, Xbox Series
  // about 151 x 61 x 106 mm; both read as roughly 3:2 from above). The canvas is 1000 x 640 and the
  // body is 820 wide, so 1 mm is about 5.1 units.
  //  DualSense: sticks side by side low in the middle, 230 apart (28% of the width), 440 down;
  //             d-pad and face buttons each about 29% of the width either side of the centre;
  //             touchpad about 30% of the width, between the Create / Options buttons; the PS
  //             button and mute button sit in a column under it, between the sticks. White shell,
  //             black centre panel that runs from the touchpad down around the sticks, light bar
  //             glowing along the touchpad edges. L1/R1 sit on the shoulders, L2/R2 behind them.
  //  Xbox:      left stick high on the left (28% in), right stick low and right of centre,
  //             d-pad low left of centre, face buttons high on the right, mirroring the left
  //             stick; Xbox button on the centre line, View / Menu flanking it a little lower,
  //             Share on the centre line below. Carbon black shell, rounded shoulders, long
  //             bumpers, triggers behind them.
  import { tp } from './touchpad.svelte'

  let { ps, b, ax, idle, tilt }: { ps: boolean; b: number[]; ax: number[]; idle: boolean; tilt?: string } = $props()
  const lit = (i: number) => b[i] > 0.5
  const dead = (v: number) => (Math.abs(v) < 0.08 ? 0 : v)
  // the touchpad on the drawing: x 378 to 622, y 176 to 288
  const tx = (v: number) => 386 + v * 228, ty = (v: number) => 184 + v * 96

  // A body outline given as its right half (top centre to bottom centre); the left half is mirrored.
  type Seg = number[]
  function sym(sx: number, sy: number, segs: Seg[]): string {
    const m = (x: number) => 1000 - x
    const pts: [number, number][] = [[sx, sy]]
    let d = `M${sx} ${sy}`
    for (const s of segs) {
      d += s.length === 2 ? ` L${s[0]} ${s[1]}` : ` C${s.join(' ')}`
      pts.push([s[s.length - 2], s[s.length - 1]])
    }
    for (let i = segs.length - 1; i >= 0; i--) {
      const s = segs[i], to = pts[i]
      d += s.length === 2 ? ` L${m(to[0])} ${to[1]}` : ` C${m(s[2])} ${s[3]} ${m(s[0])} ${s[1]} ${m(to[0])} ${to[1]}`
    }
    return d + ' Z'
  }
  const dsBody = sym(500, 170, [
    [690, 170], [770, 170, 820, 184, 852, 216], [884, 250, 910, 330, 928, 420], [946, 505, 950, 560, 918, 598],
    [886, 634, 832, 622, 806, 578], [782, 536, 744, 514, 690, 512], [640, 510, 560, 524, 500, 524],
  ])
  const dsPanel = sym(500, 160, [
    [650, 160], [676, 160, 684, 180, 680, 210], [674, 262, 664, 322, 672, 376], [680, 420, 714, 436, 714, 480],
    [714, 520, 700, 540, 650, 546], [600, 552, 540, 552, 500, 552],
  ])
  const xbBody = sym(500, 182, [
    [670, 182], [770, 182, 838, 206, 872, 268], [898, 318, 918, 410, 930, 490], [942, 566, 928, 612, 882, 620],
    [840, 626, 812, 592, 786, 552], [762, 514, 730, 508, 690, 508], [620, 508, 560, 510, 500, 510],
  ])
</script>

<svg viewBox="0 0 1000 640" class="pad" class:idle aria-hidden="true" style:transform={tilt}>
  <defs>
    <linearGradient id="pa-white" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fbfbfd"/><stop offset="0.5" stop-color="#e4e7ee"/><stop offset="1" stop-color="#c3c8d3"/></linearGradient>
    <linearGradient id="pa-panel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2c2e36"/><stop offset="0.5" stop-color="#17181d"/><stop offset="1" stop-color="#0b0c0f"/></linearGradient>
    <linearGradient id="pa-carbon" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#454852"/><stop offset="0.45" stop-color="#262830"/><stop offset="1" stop-color="#14151a"/></linearGradient>
    <linearGradient id="pa-wkey" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#d2d6df"/></linearGradient>
    <linearGradient id="pa-dkey" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a4d58"/><stop offset="1" stop-color="#1b1d23"/></linearGradient>
    <linearGradient id="pa-trig-w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f5f6fa"/><stop offset="1" stop-color="#cfd3dc"/></linearGradient>
    <linearGradient id="pa-trig-d" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3c3f49"/><stop offset="1" stop-color="#1c1e24"/></linearGradient>
    <linearGradient id="pa-sheen" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.38"/><stop offset="0.35" stop-color="#fff" stop-opacity="0.06"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <linearGradient id="pa-pad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b3e48"/><stop offset="1" stop-color="#23252c"/></linearGradient>
    <radialGradient id="pa-cap" cx="0.4" cy="0.32" r="0.8"><stop offset="0" stop-color="#555965"/><stop offset="1" stop-color="#1a1c22"/></radialGradient>
    <linearGradient id="pa-fill" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#8b7bff"/><stop offset="1" stop-color="#4fb6ff"/></linearGradient>
    <pattern id="pa-grip" width="9" height="9" patternUnits="userSpaceOnUse"><circle cx="4.5" cy="4.5" r="1.3" fill="#fff" fill-opacity="0.09"/></pattern>
    <filter id="pa-blur" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="5"/></filter>
    <clipPath id="pa-ds-body"><path d={dsBody} /></clipPath>
    <clipPath id="pa-xb-body"><path d={xbBody} /></clipPath>
    <clipPath id="pa-trig"><rect x="668" y="56" width="150" height="124" rx="38"/></clipPath>
  </defs>

  {#snippet trigger(side: 'L' | 'R', idx: number, tone: 'w' | 'd', rot: number)}
    <g transform={side === 'R' ? '' : 'translate(1000 0) scale(-1 1)'}>
      <g transform="rotate({rot} 743 118)">
        <rect x="668" y="56" width="150" height="124" rx="38" class="trg {tone}" />
        <rect x="668" y={56 + 124 * (1 - b[idx])} width="150" height={124 * b[idx]} fill="url(#pa-fill)" clip-path="url(#pa-trig)" />
        <path d="M690 78 Q743 62 796 78" class="sh" />
      </g>
    </g>
  {/snippet}
  {#snippet bumper(side: 'L' | 'R', idx: number, tone: 'w' | 'd', x: number, w: number, rot: number, cx: number, cy: number)}
    <g transform={side === 'R' ? '' : 'translate(1000 0) scale(-1 1)'}>
      <g transform="rotate({rot} {cx} {cy})">
        <rect {x} y="146" width={w} height="46" rx="23" class="key {tone}" class:lit={lit(idx)} />
        <path d="M{x + 24} 158 L{x + w - 24} 158" class="sh" />
      </g>
    </g>
  {/snippet}
  {#snippet stick(x: number, y: number, ix: number, iy: number, bi: number, wr: number, cr: number)}
    <g transform="translate({x} {y})">
      <circle r={wr} class="well" />
      <circle r={wr - 6} class="well-in" />
      <g transform="translate({dead(ax[ix]) * 20} {dead(ax[iy]) * 20})">
        <circle cy="6" r={cr} class="cap-sh" />
        <circle r={cr} class="cap" class:lit={lit(bi)} />
        <circle r={cr - 8} class="cap-ring" />
        <circle r={cr - 17} class="cap-dish" class:lit={lit(bi)} />
      </g>
    </g>
  {/snippet}
  {#snippet dpad(tone: 'w' | 'd', wr: number)}
    <circle r={wr} class="well soft" />
    {#each [[0, 12], [90, 15], [180, 13], [270, 14]] as [rot, bi]}
      <g transform="rotate({rot})">
        <path d="M-17 -12 L-17 -38 Q-17 -50 -6 -50 L6 -50 Q17 -50 17 -38 L17 -12 Z" class="key {tone}" class:lit={lit(bi)} />
        <path d="M-7 -33 L7 -33 L0 -42 Z" class="mk" />
      </g>
    {/each}
    <rect x="-17" y="-17" width="34" height="34" class="hub {tone}" />
  {/snippet}

  {#if ps}
    <!-- DualSense -->
    {@render trigger('L', 6, 'w', 8)}
    {@render trigger('R', 7, 'w', 8)}
    <text x="257" y="112" class="lbl dark">L2</text>
    <text x="743" y="112" class="lbl dark">R2</text>

    <path d={dsBody} class="shell w" />
    <g clip-path="url(#pa-ds-body)">
      <path d={dsPanel} fill="url(#pa-panel)" />
      <path d={dsBody} fill="url(#pa-sheen)" />
    </g>
    <path d={dsBody} class="rim w" />

    <!-- light bar around the touchpad -->
    <path d="M370 184 L370 262 Q370 296 404 296 L596 296 Q630 296 630 262 L630 184" class="bar-glow" filter="url(#pa-blur)" />
    <path d="M370 184 L370 262 Q370 296 404 296 L596 296 Q630 296 630 262 L630 184" class="bar" />
    <!-- touchpad -->
    <path d="M388 176 L612 176 Q622 176 622 186 L622 258 Q622 288 592 288 L408 288 Q378 288 378 258 L378 186 Q378 176 388 176 Z" class="tpad" class:lit={lit(17)} />
    {#each tp.points as f, i (i)}{#if f}<circle cx={tx(f[0])} cy={ty(f[1])} r="13" class="finger" />{/if}{/each}
    <!-- create, options -->
    <g transform="rotate(8 344 214)"><rect x="336" y="196" width="16" height="38" rx="8" class="key d" class:lit={lit(8)} /></g>
    <g transform="rotate(-8 656 214)"><rect x="648" y="196" width="16" height="38" rx="8" class="key d" class:lit={lit(9)} /></g>
    <!-- PS button, mute button and microphone holes -->
    <circle cx="500" cy="338" r="19" class="key d" class:lit={lit(16)} />
    <circle cx="500" cy="338" r="9" class="ring" class:on={lit(16)} />
    <rect x="482" y="380" width="36" height="14" rx="7" class="key d" />
    <circle cx="500" cy="387" r="2.4" class="dotm" />
    {#each [-24, -12, 0, 12, 24] as dx}<circle cx={500 + dx} cy="412" r="1.7" class="hole" />{/each}

    <!-- d-pad and face buttons on the white grips -->
    <g transform="translate(262 312)">{@render dpad('w', 66)}</g>
    <g transform="translate(738 312)">
      <circle r="84" class="well soft" />
      <circle cy="-46" r="26" class="fb" class:lit-tri={lit(3)} /><path d="M0 -58 L11 -38 L-11 -38 Z" class="sym tri" class:dark={lit(3)} />
      <circle cx="46" r="26" class="fb" class:lit-cir={lit(1)} /><circle cx="46" r="10.5" class="sym cir" class:dark={lit(1)} />
      <circle cy="46" r="26" class="fb" class:lit-crs={lit(0)} /><path d="M-9.5 36.5 L9.5 55.5 M9.5 36.5 L-9.5 55.5" class="sym crs" class:dark={lit(0)} />
      <circle cx="-46" r="26" class="fb" class:lit-sqr={lit(2)} /><rect x="-55.5" y="-9.5" width="19" height="19" rx="2" class="sym sqr" class:dark={lit(2)} />
    </g>

    {@render stick(385, 442, 0, 1, 10, 56, 44)}
    {@render stick(615, 442, 2, 3, 11, 56, 44)}
    {@render bumper('L', 4, 'w', 650, 200, 9, 750, 170)}
    {@render bumper('R', 5, 'w', 650, 200, 9, 750, 170)}
    <text x="250" y="177" class="lbl dark" class:inv={lit(4)}>L1</text>
    <text x="750" y="177" class="lbl dark" class:inv={lit(5)}>R1</text>
  {:else}
    <!-- Xbox -->
    {@render trigger('L', 6, 'd', 6)}
    {@render trigger('R', 7, 'd', 6)}
    <text x="257" y="112" class="lbl">LT</text>
    <text x="743" y="112" class="lbl">RT</text>

    <path d={xbBody} class="shell d" />
    <g clip-path="url(#pa-xb-body)">
      <rect x="0" y="380" width="1000" height="260" fill="url(#pa-grip)" />
      <path d={xbBody} fill="url(#pa-sheen)" opacity="0.5" />
    </g>
    <path d={xbBody} class="rim d" />

    {@render bumper('L', 4, 'd', 615, 225, 10, 725, 168)}
    {@render bumper('R', 5, 'd', 615, 225, 10, 725, 168)}
    <text x="272" y="186" class="lbl" class:inv={lit(4)}>LB</text>
    <text x="728" y="186" class="lbl" class:inv={lit(5)}>RB</text>

    <!-- view, Xbox button, menu, share -->
    <circle cx="428" cy="256" r="16" class="key d" class:lit={lit(8)} />
    <rect x="421" y="249" width="10" height="10" rx="1.5" class="mk-l" class:on={lit(8)} /><rect x="425" y="253" width="10" height="10" rx="1.5" class="mk-l fillbg" class:on={lit(8)} />
    <circle cx="572" cy="256" r="16" class="key d" class:lit={lit(9)} />
    <path d="M564 250 H580 M564 256 H580 M564 262 H580" class="mk-l" class:on={lit(9)} />
    <circle cx="500" cy="244" r="30" class="key d" class:lit={lit(16)} />
    <circle cx="500" cy="244" r="20" class="ring" class:on={lit(16)} /><path d="M489 233 Q500 244 511 255 M511 233 Q500 244 489 255" class="mk-l" class:on={lit(16)} />
    <rect x="484" y="326" width="32" height="15" rx="7.5" class="key d" class:lit={lit(17)} />
    <rect x="493" y="331" width="14" height="5" rx="2.5" class="mk-fill" class:on={lit(17)} />

    <!-- sticks, d-pad, face buttons -->
    {@render stick(288, 296, 0, 1, 10, 62, 46)}
    {@render stick(612, 418, 2, 3, 11, 62, 46)}
    <g transform="translate(388 418)">{@render dpad('d', 66)}</g>
    <g transform="translate(712 296)">
      <circle r="84" class="well soft" />
      <circle cy="-46" r="28" class="fb" class:lit-y={lit(3)} /><text y="-37" class="fl y" class:dark={lit(3)}>Y</text>
      <circle cy="46" r="28" class="fb" class:lit-a={lit(0)} /><text y="55" class="fl a" class:dark={lit(0)}>A</text>
      <circle cx="-46" r="28" class="fb" class:lit-x={lit(2)} /><text x="-46" y="9" class="fl x" class:dark={lit(2)}>X</text>
      <circle cx="46" r="28" class="fb" class:lit-b={lit(1)} /><text x="46" y="9" class="fl bb" class:dark={lit(1)}>B</text>
    </g>
  {/if}
</svg>

<style>
  .pad { width: 100%; max-width: 1080px; filter: drop-shadow(0 50px 70px rgba(0, 0, 0, 0.55)); transition: opacity 0.4s, filter 0.4s; }
  .pad.idle { opacity: 0.35; filter: grayscale(0.4) drop-shadow(0 50px 70px rgba(0, 0, 0, 0.55)); }
  .shell.w { fill: url(#pa-white); }
  .shell.d { fill: url(#pa-carbon); }
  .rim { fill: none; stroke-width: 2; }
  .rim.w { stroke: rgba(120, 128, 150, 0.55); }
  .rim.d { stroke: rgba(255, 255, 255, 0.2); }
  .sh { fill: none; stroke: rgba(255, 255, 255, 0.35); stroke-width: 3; stroke-linecap: round; }
  .trg { stroke-width: 2; }
  .trg.w { fill: url(#pa-trig-w); stroke: rgba(120, 128, 150, 0.55); }
  .trg.d { fill: url(#pa-trig-d); stroke: rgba(255, 255, 255, 0.2); }
  .key { stroke-width: 2; transition: fill 0.06s, filter 0.06s; }
  .key.w { fill: url(#pa-wkey); stroke: rgba(120, 128, 150, 0.6); }
  .key.d { fill: url(#pa-dkey); stroke: rgba(255, 255, 255, 0.22); }
  .key.w.lit { fill: #6f93ff; stroke: #fff; filter: drop-shadow(0 0 14px rgba(111, 147, 255, 0.95)); }
  .key.d.lit { fill: #fff; stroke: #fff; filter: drop-shadow(0 0 14px rgba(170, 195, 255, 0.95)); }
  .hub.w { fill: url(#pa-wkey); } .hub.d { fill: #2a2d36; }
  .mk { fill: rgba(120, 128, 150, 0.7); }
  .mk-l { fill: none; stroke: rgba(255, 255, 255, 0.75); stroke-width: 2.4; stroke-linecap: round; pointer-events: none; }
  .mk-l.fillbg { fill: #2a2d36; }
  .mk-fill { fill: rgba(255, 255, 255, 0.7); } .mk-fill.on { fill: #0a0c14; }
  .mk-l.on, .ring.on { stroke: #0a0c14; }
  .mk-l.fillbg.on { fill: #fff; }
  .ring { fill: none; stroke: rgba(255, 255, 255, 0.5); stroke-width: 2; }
  .dotm { fill: #f59e5b; }
  .hole { fill: rgba(255, 255, 255, 0.25); }
  .tpad { fill: url(#pa-pad); stroke: rgba(255, 255, 255, 0.22); stroke-width: 2; transition: fill 0.06s; }
  .tpad.lit { fill: #dfe6ff; filter: drop-shadow(0 0 14px rgba(160, 190, 255, 0.9)); }
  .bar { fill: none; stroke: #5bb0ff; stroke-width: 4; stroke-linecap: round; }
  .bar-glow { fill: none; stroke: #2f8cff; stroke-width: 9; stroke-linecap: round; opacity: 0.85; }
  .finger { fill: url(#pa-fill); stroke: #fff; stroke-width: 3; filter: drop-shadow(0 0 10px rgba(120, 150, 255, 0.9)); }
  .well { fill: #0c0d12; stroke: rgba(255, 255, 255, 0.12); stroke-width: 2; }
  .well-in { fill: #14161c; }
  .well.soft { fill: rgba(10, 12, 20, 0.12); stroke: rgba(120, 128, 150, 0.22); stroke-width: 1.5; }
  .cap-sh { fill: rgba(0, 0, 0, 0.5); }
  .cap { fill: url(#pa-cap); stroke: rgba(255, 255, 255, 0.28); stroke-width: 2; transition: fill 0.06s; }
  .cap.lit { fill: #fff; }
  .cap-ring { fill: none; stroke: rgba(255, 255, 255, 0.1); stroke-width: 2; }
  .cap-dish { fill: rgba(0, 0, 0, 0.35); stroke: rgba(255, 255, 255, 0.08); stroke-width: 1.5; }
  .cap-dish.lit { fill: rgba(150, 165, 200, 0.5); }
  .fb { fill: url(#pa-dkey); stroke: rgba(255, 255, 255, 0.22); stroke-width: 2; transition: fill 0.06s; }
  .sym { fill: none; stroke-width: 4; stroke-linecap: round; stroke-linejoin: round; pointer-events: none; }
  .sym.tri { stroke: #34d399; } .sym.cir { stroke: #f87171; } .sym.crs { stroke: #60a5fa; } .sym.sqr { stroke: #f472b6; }
  .sym.dark { stroke: #0a0c14; }
  .fb.lit-tri { fill: #34d399; filter: drop-shadow(0 0 16px #34d399); }
  .fb.lit-cir { fill: #f87171; filter: drop-shadow(0 0 16px #f87171); }
  .fb.lit-crs { fill: #60a5fa; filter: drop-shadow(0 0 16px #60a5fa); }
  .fb.lit-sqr { fill: #f472b6; filter: drop-shadow(0 0 16px #f472b6); }
  .fb.lit-a { fill: #4ade80; filter: drop-shadow(0 0 16px #4ade80); }
  .fb.lit-b { fill: #f87171; filter: drop-shadow(0 0 16px #f87171); }
  .fb.lit-x { fill: #60a5fa; filter: drop-shadow(0 0 16px #60a5fa); }
  .fb.lit-y { fill: #fbbf24; filter: drop-shadow(0 0 16px #fbbf24); }
  .lbl { fill: rgba(255, 255, 255, 0.6); font: 700 20px Inter, sans-serif; text-anchor: middle; pointer-events: none; }
  .lbl.dark { fill: rgba(40, 46, 66, 0.75); }
  .lbl.inv { fill: #0a0c14; }
  .fl { font: 800 28px Inter, sans-serif; text-anchor: middle; pointer-events: none; }
  .fl.a { fill: #4ade80; } .fl.bb { fill: #f87171; } .fl.x { fill: #60a5fa; } .fl.y { fill: #fbbf24; }
  .fl.dark { fill: #0a0c14; }
</style>
