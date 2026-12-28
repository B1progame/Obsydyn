<script lang="ts">
  // One card on the game page: how this game runs. Applied when it starts, put back when it ends.
  import Row from './Row.svelte'
  import { app, gs, setG, gbool } from './state.svelte'
  import { tr } from './lang.svelte'
  import { pairs } from './Opt'
  import { api, type PerfInfo, type PerfProfile, type DisplayInfo, type UpscaleCaps, type AudioInfo } from './api'
  let { g }: { g: { id: string } } = $props()

  let info = $state<PerfInfo | null>(null)
  let disp = $state<DisplayInfo | null>(null)
  let caps = $state<UpscaleCaps | null>(null)
  let aud = $state<AudioInfo | null>(null)
  $effect(() => {
    api.perfInfo().then(v => (info = v)).catch(() => {})
    api.displayInfo().then(v => (disp = v)).catch(() => {})
    api.audioInfo().then(v => (aud = v)).catch(() => {})
    api.upscaleCaps().then(v => (caps = v)).catch(() => {})
  })
  const key = $derived('perf:' + g.id)
  const p = $derived<PerfProfile>({ hud: '', cap: 0, hz: 0, power: '', ...(() => { try { return JSON.parse(gs(key, '{}')) } catch { return {} } })() })
  async function put(patch: Partial<PerfProfile>) {
    const n = { ...p, ...patch }
    const empty = !n.hud && !n.cap && !n.hz && !n.power && !n.vol && !n.out && !n.hdr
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
{#if caps?.lossless}
  <Row label="Lossless Scaling" desc="For this game. It works for games Obsydyn starts." kind="cycle" value={gs('ls:' + g.id, '')} options={pairs(linux ? [['', 'Like all games'], ['off', 'Off'], ['frame', 'Frame generation']] : [['', 'Like all games'], ['off', 'Off'], ['frame', 'Frame generation'], ['upscale', 'Upscaling'], ['both', 'Both']])} onchange={v => setG('ls:' + g.id, String(v))} />
  {#if ['frame', 'both'].includes(gs('ls:' + g.id, ''))}<Row label="Frame generation" kind="cycle" value={gs('ls_mult:' + g.id, '')} options={pairs([['', 'Like all games'], ['2', 'x2'], ['3', 'x3']])} onchange={v => setG('ls_mult:' + g.id, String(v))} />{/if}
  {#if !linux && ['upscale', 'both'].includes(gs('ls:' + g.id, ''))}<Row label="Scaling type" kind="cycle" value={gs('ls_type:' + g.id, '')} options={pairs([['', 'Like all games'], ['LS1', 'LS1'], ['FSR', 'FSR']])} onchange={v => setG('ls_type:' + g.id, String(v))} />{/if}
{/if}
{#if info?.power_options.length}
  <Row label="Power profile" desc={`While this game runs. Now: ${names[info.power_now ?? ''] ?? info.power_now ?? '?'}. It goes back when the game ends.`} kind="cycle" value={p.power} options={[{ v: '', l: 'Leave it' }, ...info.power_options.map(o => ({ v: o, l: names[o] ?? o }))]} onchange={v => put({ power: v as PerfProfile['power'] })} />
{/if}
<Row label="Volume for this game" desc="Set when the game starts, put back when it ends." kind="cycle" value={String(p.vol ?? 0)} options={pairs([['0', 'Leave it'], ...[10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map(v => [String(v), v + ' %'] as [string, string])])} onchange={v => put({ vol: Number(v) })} />
{#if (aud?.outputs.length ?? 0) > 1 || p.out}
  <Row label="Sound output for this game" desc="Switched when the game starts, switched back when it ends." kind="cycle" value={p.out ?? ''} options={[{ v: '', l: tr('Leave it') }, ...(aud?.outputs ?? []).map(o => ({ v: o[0], l: o[1] })), ...(p.out && !aud?.outputs.some(o => o[0] === p.out) ? [{ v: p.out, l: tr('Not connected') }] : [])]} onchange={v => put({ out: String(v) })} />
{/if}
{#if info?.hdr?.supported}
  <Row label="HDR for this game" desc={app.platform === 'linux' ? 'HDR is switched on while this game runs and back off when it ends.' : 'Windows turns HDR on while this game runs and back off when it ends.'} kind="toggle" on={p.hdr === 'on'} onchange={v => put({ hdr: v ? 'on' : '' })} />
{:else if info && !linux}
  <div class="lead">{tr('This screen does not report HDR to Windows, so there is no HDR switch here.')}</div>
{/if}

<style>
  .sub { font-size: 0.9375rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--faint); margin: 18px 4px 2px; }
  .lead { font-size: 1.0625rem; color: var(--dim); line-height: 1.45; padding: 4px 8px 8px; }
</style>
