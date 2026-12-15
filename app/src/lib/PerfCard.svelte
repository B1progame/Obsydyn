<script lang="ts">
  // One card on the game page: how this game runs. Applied when it starts, put back when it ends.
  import Row from './Row.svelte'
  import { app, gs, setG, gbool } from './state.svelte'
  import { tr } from './lang.svelte'
  import { pairs } from './Opt'
  import { api, type PerfInfo, type PerfProfile, type DisplayInfo, type UpscaleCaps } from './api'
  let { g }: { g: { id: string } } = $props()

  let info = $state<PerfInfo | null>(null)
  let disp = $state<DisplayInfo | null>(null)
  let caps = $state<UpscaleCaps | null>(null)
  $effect(() => {
    api.perfInfo().then(v => (info = v)).catch(() => {})
    api.displayInfo().then(v => (disp = v)).catch(() => {})
    api.upscaleCaps().then(v => (caps = v)).catch(() => {})
  })
  const key = $derived('perf:' + g.id)
  const p = $derived<PerfProfile>({ hud: '', cap: 0, hz: 0, power: '', ...(() => { try { return JSON.parse(gs(key, '{}')) } catch { return {} } })() })
  async function put(patch: Partial<PerfProfile>) {
    const n = { ...p, ...patch }
    const empty = !n.hud && !n.cap && !n.hz && !n.power
    await setG(key, empty ? '' : JSON.stringify(n))
  }
  const linux = $derived(app.platform === 'linux')
  const hudDefault = $derived(gbool('perf_hud', false))
  const rates = $derived([...new Set((disp?.modes ?? []).filter(m => disp?.current && m.w === disp.current.w && m.h === disp.current.h).map(m => m.hz))].sort((a, b) => b - a))
  const names: Record<string, string> = { performance: 'Performance', balanced: 'Balanced', saver: 'Power saver' }
  const hudDesc = $derived(
    linux
      ? info && !info.fps_tool_ready ? tr('MangoHud shows the real frame rate, CPU and GPU in the game. It is not installed: install the package "mangohud" with your package manager, or the Flatpak "org.freedesktop.Platform.VulkanLayer.MangoHud".')
        : tr('MangoHud draws the frame rate, CPU and GPU over the game. Steam games started through Steam need it in their launch options: mangohud %command%.')
      : info && !info.fps_tool_ready ? tr('A small window with the system load. The real frame rate needs PresentMon (free, from Intel): put its console program in %LOCALAPPDATA%\\Obsydyn and Obsydyn uses it.')
        : tr('A small window over the game with the real frame rate (PresentMon), CPU, GPU and memory.')
  )
  const upKey = $derived('upscale:' + g.id)
  const upOpts = $derived(pairs([['', 'Like all games'], ['off', 'Off'], ...(caps?.dlss ? [['dlss', 'DLSS']] : []), ...(caps?.fsr ? [['fsr', 'FSR']] : [])] as [string, string][]))
</script>

<div class="sub">Performance</div>
<Row label="Frame rate overlay" desc={hudDesc} kind="cycle" value={p.hud} options={[{ v: '', l: hudDefault ? 'Like all games: On' : 'Like all games: Off' }, { v: 'on', l: 'On' }, { v: 'off', l: 'Off' }]} onchange={v => put({ hud: v as PerfProfile['hud'] })} />
{#if info?.can_cap}
  <Row label="Frame limit" desc="Through MangoHud. Fewer frames, a cooler PC and a calmer fan." kind="cycle" value={String(p.cap)} options={pairs([['0', 'No limit'], ['30', '30'], ['40', '40'], ['60', '60'], ['90', '90'], ['120', '120']])} onchange={v => put({ cap: Number(v) })} />
{:else if info}
  <div class="lead">{tr('A frame limit on Windows is set in the graphics driver (NVIDIA app or AMD Software, Max Frame Rate) or in the game. Obsydyn cannot do it safely from outside, so it does not pretend to.')}</div>
{/if}
{#if rates.length > 1}
  <Row label="Screen refresh rate" desc="While this game runs. The screen goes back when it ends." kind="cycle" value={String(p.hz)} options={[{ v: '0', l: 'Leave it' }, ...rates.map(h => ({ v: String(h), l: h + ' Hz' }))]} onchange={v => put({ hz: Number(v) })} />
{/if}
<Row label="Upscaler" desc="DLSS or FSR for this game. It works for games Obsydyn starts itself." kind="cycle" value={gs(upKey, '')} options={upOpts} onchange={v => setG(upKey, String(v))} />
{#if info?.power_options.length}
  <Row label="Power profile" desc={`While this game runs. Now: ${names[info.power_now ?? ''] ?? info.power_now ?? '?'}. It goes back when the game ends.`} kind="cycle" value={p.power} options={[{ v: '', l: 'Leave it' }, ...info.power_options.map(o => ({ v: o, l: names[o] ?? o }))]} onchange={v => put({ power: v as PerfProfile['power'] })} />
{/if}

<style>
  .sub { font-size: 0.9375rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--faint); margin: 18px 4px 2px; }
  .lead { font-size: 1.0625rem; color: var(--dim); line-height: 1.45; padding: 4px 8px 8px; }
</style>
