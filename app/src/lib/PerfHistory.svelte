<script lang="ts">
  // The performance history of one game: every play is kept with its frame rate (when a frame tool gives it),
  // load, temperatures and battery, drawn as a line. Pick a play, or two, to see stutter and heat and compare them.
  import Row from './Row.svelte'
  import { gs, setG, toast } from './state.svelte'
  import { tr, tf, locale } from './lang.svelte'
  import { api } from './api'
  import type { PerfHistory, PerfSession, PerfSample } from './w3atypes'
  let { g }: { g: { id: string } } = $props()

  let h = $state<PerfHistory | null>(null)
  let a = $state(0)
  let b = $state(-1)
  let metric = $state<'fps' | 'temp' | 'load' | 'bat'>('fps')
  let armed = $state(false)
  const sessions = $derived(h?.sessions ?? [])
  const A = $derived<PerfSession | undefined>(sessions[a])
  const B = $derived<PerfSession | undefined>(b >= 0 ? sessions[b] : undefined)

  $effect(() => { const id = g.id; h = null; a = 0; b = -1; api.perfHistory(id).then(x => { if (id === g.id) h = x }).catch(() => {}) })

  const when = (s: number) => new Date(s * 1000).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  const mins = (s: number) => (s >= 3600 ? Math.floor(s / 3600) + ' h ' + Math.round((s % 3600) / 60) + ' min' : Math.max(1, Math.round(s / 60)) + ' min')
  const num = (x: number | null | undefined, unit = '') => (x === null || x === undefined ? '–' : Math.round(x) + unit)

  type Line = { key: string; label: string; get: (p: PerfSample) => number | null | undefined }
  const LINES: Record<string, Line[]> = {
    fps: [{ key: 'fps', label: 'Frames per second', get: p => p.fps }],
    temp: [{ key: 'cpu_t', label: 'Processor', get: p => p.cpu_t }, { key: 'gpu_t', label: 'Graphics', get: p => p.gpu_t }],
    load: [{ key: 'cpu', label: 'Processor', get: p => p.cpu }, { key: 'gpu', label: 'Graphics', get: p => p.gpu }],
    bat: [{ key: 'bat', label: 'Battery', get: p => p.bat }],
  }
  const lines = $derived(LINES[metric])
  const W = 800, H = 220, L = 46, R = 10, T = 12, Bm = 26
  const vals = (s: PerfSession | undefined) => (s ? s.points.flatMap(p => lines.map(l => l.get(p)).filter((x): x is number => typeof x === 'number')) : [])
  const hi = $derived.by(() => { const m = Math.max(1, ...vals(A), ...vals(B)); const step = m > 200 ? 50 : m > 100 ? 20 : m > 40 ? 10 : 5; return Math.ceil(m / step) * step })
  const tMax = $derived(Math.max(60, A?.points.at(-1)?.t ?? 0, B?.points.at(-1)?.t ?? 0))
  const x = (t: number) => L + (t / tMax) * (W - L - R)
  const y = (v: number) => T + (1 - v / hi) * (H - T - Bm)
  function path(s: PerfSession | undefined, l: Line) {
    if (!s) return ''
    let d = '', pen = false
    for (const p of s.points) { const v = l.get(p); if (typeof v !== 'number') { pen = false; continue } d += (pen ? 'L' : 'M') + x(p.t).toFixed(1) + ' ' + y(v).toFixed(1); pen = true }
    return d
  }
  const grid = $derived([0, 0.25, 0.5, 0.75, 1].map(f => Math.round(hi * f)))
  const empty = $derived(A ? !lines.some(l => A.points.some(p => typeof l.get(p) === 'number')) : true)
  const unit = $derived(metric === 'temp' ? '°' : metric === 'load' || metric === 'bat' ? '%' : '')
  const METRICS = [{ v: 'fps', l: tr('Frames per second') }, { v: 'temp', l: tr('Temperature') }, { v: 'load', l: tr('Load') }, { v: 'bat', l: tr('Battery') }]

  type Stat = { k: string; a: string; b?: string; bad?: boolean }
  const stats = $derived.by<Stat[]>(() => {
    if (!A) return []
    const s = A.sum, t = B?.sum
    const pair = (k: string, f: (m: typeof s) => string, bad = false): Stat => ({ k, a: f(s), b: t ? f(t) : undefined, bad })
    const out: Stat[] = []
    if (s.avg_fps !== null) out.push(pair('Average frame rate', m => num(m.avg_fps)), pair('Slowest 1 percent', m => num(m.low_fps)), pair('Stutters', m => String(m.stutters), s.stutters > 3))
    out.push(pair('Hottest processor', m => num(m.max_cpu_t, '°'), (s.max_cpu_t ?? 0) >= 90), pair('Hottest graphics', m => num(m.max_gpu_t, '°'), (s.max_gpu_t ?? 0) >= 85), pair('Time too hot', m => (m.hot_secs ? mins(m.hot_secs) : '–'), s.hot_secs > 60))
    if (s.bat_used !== null) out.push(pair('Battery used', m => num(m.bat_used, '%')))
    return out
  })
  const verdict = $derived.by(() => {
    if (!A) return ''
    const s = A.sum
    if (s.hot_secs > 60) return tf('It ran hot for {0}. A lower power level or frame limit keeps it cooler.', mins(s.hot_secs))
    if (s.stutters > 3) return tf('The frame rate dipped {0} times. Check the temperature and the load of the same play.', s.stutters)
    return s.avg_fps !== null || s.max_cpu_t !== null ? tr('No stutter or heat to worry about in this play.') : ''
  })
  async function clear() { if (!armed) { armed = true; setTimeout(() => (armed = false), 3000); return } armed = false; await api.perfHistoryClear(g.id).catch(e => toast(String(e))); h = await api.perfHistory(g.id).catch(() => h); a = 0; b = -1 }
  const toggle = (on: boolean) => setG('perfhist_off', on ? '' : 'true').then(() => api.perfHistory(g.id).then(r => (h = r)))
</script>

<div class="sub">Performance history</div>
<Row label="Write down how it runs" desc="While the game runs, Obsydyn notes the numbers of this PC every few seconds: load, temperature, frame rate and battery. It never looks into the game." kind="toggle" on={gs('perfhist_off', '') !== 'true'} onchange={v => toggle(!!v)} />
{#if h && !sessions.length}
  <div class="lead">{h.now ? tr('The numbers of this play are being noted. They show here when the game ends.') : tr('Nothing yet. Play this game for a few minutes and its numbers show up here.')}</div>
{:else if A}
  <div class="sess" role="list">
    {#each sessions as s, i (s.start)}
      <div class="si lg-inset" class:cur={i === a} class:cmp={i === b} role="listitem">
        <button class="pick" data-f type="button" onclick={() => { a = i; if (b === i) b = -1 }}>
          <b>{when(s.start)}</b><small>{mins(s.secs)}{s.sum.avg_fps !== null ? ' · ' + num(s.sum.avg_fps) + ' fps' : ''}{s.sum.stutters ? ' · ' + tr('Stutters') + ' ' + s.sum.stutters : ''}</small>
        </button>
        {#if i !== a}<button class="lg-pill sm" class:onp={i === b} data-f type="button" onclick={() => (b = b === i ? -1 : i)}>{i === b ? tr('Comparing') : tr('Compare')}</button>{/if}
      </div>
    {/each}
  </div>

  <Row label="Show" kind="cycle" value={metric} options={METRICS} onchange={v => (metric = v as typeof metric)} />
  <div class="chart lg-inset">
    {#if empty}
      <div class="none">{metric === 'fps' ? (h?.fps_tool ? tr('This play has no frame rate. The frame tool needs permission to read frames.') : tr('A frame rate needs PresentMon (Windows) or MangoHud (Linux). Temperature and load are noted without it.')) : tr('This play has no numbers for this.')}</div>
    {:else}
      <svg viewBox="0 0 {W} {H}" role="img" aria-label={tr(METRICS.find(m => m.v === metric)!.l)}>
        {#each grid as v}<line x1={L} x2={W - R} y1={y(v)} y2={y(v)} class="gl" /><text x={L - 8} y={y(v) + 5} class="gt" text-anchor="end">{v}{unit}</text>{/each}
        {#each [0, 0.5, 1] as f}<text x={x(tMax * f)} y={H - 6} class="gt" text-anchor={f === 0 ? 'start' : f === 1 ? 'end' : 'middle'}>{mins(Math.round(tMax * f))}</text>{/each}
        {#if metric === 'temp'}<line x1={L} x2={W - R} y1={y(Math.min(hi, 90))} y2={y(Math.min(hi, 90))} class="hot" />{/if}
        {#each lines as l, i}
          {#if B}<path d={path(B, l)} class="ln b" class:c2={i === 1} />{/if}
          <path d={path(A, l)} class="ln" class:c2={i === 1} />
        {/each}
      </svg>
      <div class="key">{#each lines as l, i}<span><i class:c2={i === 1}></i>{l.label}</span>{/each}{#if B}<span><i class="dash"></i>{tr('The other play')}</span>{/if}</div>
    {/if}
  </div>

  <div class="stats">
    {#each stats as s (s.k)}
      <div class="st lg-inset" class:bad={s.bad}><small>{s.k}</small><b>{s.a}</b>{#if s.b !== undefined}<em>{s.b}</em>{/if}</div>
    {/each}
  </div>
  {#if verdict}<div class="lead">{verdict}</div>{/if}
  {#if h?.left_min}<div class="lead">{tf('About {0} of play left on this battery at this pace.', mins(h.left_min * 60))}</div>{/if}
  <Row label="Delete the history of this game" kind="button" danger value={armed ? 'Confirm' : 'Delete'} onclick={clear} />
{/if}

<style>
  .sub { display: flex; align-items: center; gap: 14px; font-size: 0.9375rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--faint); margin: 18px 4px 2px; }
  .lead { font-size: 1.0625rem; color: var(--dim); padding: 4px 8px 8px; line-height: 1.4; }
  .sess { display: flex; flex-direction: column; gap: 10px; padding: 2px 0 6px; max-height: 484px; overflow-y: auto; margin: -26px -26px -50px; padding: 26px 26px 50px; }
  .si { display: flex; align-items: center; gap: 12px; border-radius: 26px; padding: 6px 14px 6px 6px; flex: none; }
  .si.cur { box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--ac) 70%, transparent); }
  .pick { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; text-align: left; padding: 10px 22px; border-radius: 22px; background: none; border: 0; color: inherit; font: inherit; }
  .pick b { font-size: 1.1875rem; font-weight: 600; }
  .pick small { font-size: 1rem; color: var(--dim); }
  .si .lg-pill { height: 48px; padding: 0 20px; }
  .onp { background: linear-gradient(180deg, color-mix(in srgb, var(--ac) 46%, rgba(255, 255, 255, 0.2)), color-mix(in srgb, var(--ac) 24%, rgba(20, 24, 50, 0.6))); }
  .chart { border-radius: 30px; padding: 20px 22px 14px; display: flex; flex-direction: column; gap: 10px; }
  svg { width: 100%; height: auto; display: block; }
  .gl { stroke: rgba(255, 255, 255, 0.08); stroke-width: 1; }
  .gt { fill: var(--faint); font-size: 12px; font-variant-numeric: tabular-nums; }
  .ln { fill: none; stroke: var(--ac); stroke-width: 2.4; stroke-linejoin: round; stroke-linecap: round; }
  .ln.c2 { stroke: #ffb27a; }
  .ln.b { stroke-dasharray: 6 5; opacity: 0.6; stroke-width: 2; }
  .hot { stroke: rgba(255, 140, 120, 0.45); stroke-dasharray: 3 5; }
  .key { display: flex; flex-wrap: wrap; gap: 20px; font-size: 1rem; color: var(--dim); }
  .key span { display: inline-flex; align-items: center; gap: 8px; }
  .key i { width: 22px; height: 4px; border-radius: 2px; background: var(--ac); }
  .key i.c2 { background: #ffb27a; }
  .key i.dash { background: repeating-linear-gradient(90deg, var(--dim) 0 6px, transparent 6px 11px); }
  .none { padding: 40px 12px; text-align: center; color: var(--dim); font-size: 1.0625rem; line-height: 1.4; }
  .stats { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 12px; padding: 4px 0; }
  .st { border-radius: 26px; padding: 16px 20px; display: flex; flex-direction: column; gap: 4px; }
  .st small { color: var(--dim); font-size: 0.9375rem; }
  .st b { font-size: 1.75rem; font-weight: 700; font-variant-numeric: tabular-nums; }
  .st em { font-style: normal; font-size: 1.125rem; color: var(--dim); font-variant-numeric: tabular-nums; }
  .st.bad b { color: #ffb27a; }
</style>
