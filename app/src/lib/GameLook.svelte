<script lang="ts">
  // The game page's "Look": curated screen looks with sliders and a live preview. Windows puts ReShade next to
  // the game (after a yes), Linux uses vkBasalt through the start (see reshade.rs). The preview is a
  // CSS and SVG approximation drawn over the game's own art, not the game itself.
  import Row from './Row.svelte'
  import Art from './Art.svelte'
  import { toast } from './state.svelte'
  import { tr } from './lang.svelte'
  import { api, type LookStatus, type LookValues } from './api'
  import type { Game } from './types'
  let { g }: { g: Game } = $props()

  let st = $state<LookStatus | null>(null)
  let look = $state<LookValues | null>(null)
  let busy = $state('')
  let ask = $state(false)
  let split = $state(50)
  let timer: ReturnType<typeof setTimeout> | undefined
  const uid = 'lk' + Math.random().toString(36).slice(2, 8)

  async function load() {
    const id = g.id
    const v = await api.lookStatus(id).catch(() => null)
    if (id !== g.id) return
    st = v; look = v ? { ...v.look } : null
  }
  $effect(() => { g.id; st = null; look = null; ask = false; load(); return () => clearTimeout(timer) })

  const NAMES: Record<string, string> = { natural: 'Natural', vivid: 'Vivid', cinematic: 'Cinematic', sharp: 'Sharp', retro_crt: 'Retro CRT', bw: 'Black and white', off: 'Off', custom: 'Custom' }
  const options = $derived([...(look?.preset === 'custom' ? ['custom'] : []), 'natural', 'vivid', 'cinematic', 'sharp', 'retro_crt', 'bw', 'off'].map(v => ({ v, l: tr(NAMES[v]) })))
  const SLIDERS: { k: 'sharpness' | 'saturation' | 'contrast' | 'vibrance' | 'grain' | 'vignette' | 'bloom'; label: string; desc: string; min: number }[] = [
    { k: 'sharpness', label: 'Sharpness', desc: 'Crisper edges and textures', min: 0 },
    { k: 'saturation', label: 'Saturation', desc: 'Middle is unchanged', min: -50 },
    { k: 'contrast', label: 'Contrast', desc: 'Middle is unchanged', min: -50 },
    { k: 'vibrance', label: 'Vibrance', desc: 'Lifts dull colours more than strong ones', min: 0 },
    { k: 'grain', label: 'Film grain', desc: 'A fine film texture', min: 0 },
    { k: 'vignette', label: 'Vignette', desc: 'Darker corners', min: 0 },
    { k: 'bloom', label: 'Bloom', desc: 'A soft glow around bright light', min: 0 },
  ]
  const span = (_min: number) => 100
  const pctOf = (k: (typeof SLIDERS)[number]) => ((look?.[k.k] ?? 0) - k.min) / span(k.min)

  function queue() { clearTimeout(timer); timer = setTimeout(save, 350) }
  async function save() {
    if (!look) return
    const id = g.id
    try { const v = await api.lookSave(id, look); if (id === g.id && st) st = { ...v, look: st.look } } catch (e) { toast(String(e)) }
  }
  function pick(name: string) {
    const p = st?.presets.find(x => x.preset === name)
    if (!p || !look) return
    look = { ...p }; queue()
  }
  function setOn(on: boolean) {
    if (!look) return
    // turning on with nothing chosen starts from a calm look
    if (on && look.preset === 'off') { const p = st?.presets.find(x => x.preset === 'natural'); if (p) { look = { ...p }; queue(); return } }
    look = { ...look, on }; queue()
  }
  function slide(k: (typeof SLIDERS)[number], pct: number) {
    if (!look) return
    look = { ...look, [k.k]: Math.round(k.min + pct * span(k.min)), preset: 'custom', on: true }; queue()
  }

  async function run(what: string, f: () => Promise<LookStatus>, done: string) {
    if (busy) return
    busy = what
    try { const v = await f(); st = { ...v, look: look ?? v.look }; ask = false; toast(tr(done), 5000) } catch (e) { toast(tr(String(e)), 8000) }
    busy = ''
  }
  let pickDll = $state('')
  const dll = $derived(pickDll && st?.dlls.includes(pickDll) ? pickDll : st?.dll ?? '')
  const install = () => run('install', async () => { await save(); return api.lookInstall(g.id, dll, !!st?.other_dll) }, 'ReShade is installed for this game')
  const uninstall = () => run('uninstall', () => api.lookUninstall(g.id), 'ReShade was removed from this game')
  const shaders = () => run('shaders', () => api.lookShaders(g.id), 'The standard shaders are in the game folder')

  // ---- the preview ----
  const pv = $derived.by(() => {
    const l = look
    if (!l || !l.on) return { filter: 'none', sharp: 0, bloom: 0, vig: 0, grain: 0, scan: 0 }
    const contrast = 1 + (l.contrast / 50) * 0.6
    const sat = (1 + l.saturation / 50) * (1 + (l.vibrance / 100) * 0.25)
    return { filter: `${l.sharpness ? `url(#${uid})` : ''} contrast(${contrast.toFixed(3)}) saturate(${sat.toFixed(3)}) grayscale(${(l.mono / 100).toFixed(2)})`, sharp: (l.sharpness / 100) * 0.9, bloom: l.bloom / 100, vig: l.vignette / 100, grain: l.grain / 100, scan: l.scan / 100 }
  })
  let box = $state<HTMLDivElement | null>(null)
  let drag = false
  function at(e: PointerEvent) { if (!box) return; const r = box.getBoundingClientRect(); split = Math.max(2, Math.min(98, ((e.clientX - r.left) / r.width) * 100)) }
  function down(e: PointerEvent) { drag = true; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); at(e) }
  function move(e: PointerEvent) { if (drag) at(e) }
  function up() { drag = false }
  const nudge = (e: any) => (split = Math.max(2, Math.min(98, split + e.detail * 5)))
  const GRAIN = "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 0.5 0 0 0 0 0.5 0 0 0 0 0.5 0 0 0 1.4 -0.2'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>\")"
</script>

<div class="x">
  <div class="sub">{tr('Look')}</div>
  {#if !st || !look}
    <div class="note">{tr('Looking…')}</div>
  {:else if st.blocker}
    <div class="warn">{st.anticheat ? tr('This game has anti-cheat. Obsydyn leaves it alone, because a changed file next to it can get an account banned.') + ' (' + st.anticheat + ')' : tr(st.blocker)}</div>
  {:else}
    <Row label={tr('Screen look')} desc={st.platform === 'windows' ? tr('Colour and sharpness for this game only, with ReShade. Nothing changes until you install it below.') : tr('Colour and sharpness for this game only, with vkBasalt. It starts with the game.')} kind="toggle" on={look.on} onchange={v => setOn(!!v)} />
    <Row label={tr('Style')} kind="cycle" value={look.preset} {options} onchange={v => pick(String(v))} />

    <div class="pvwrap">
      <svg width="0" height="0" aria-hidden="true" style="position:absolute"><filter id={uid} color-interpolation-filters="sRGB"><feConvolveMatrix order="3" preserveAlpha="true" kernelMatrix="0 {-pv.sharp} 0 {-pv.sharp} {1 + 4 * pv.sharp} {-pv.sharp} 0 {-pv.sharp} 0" /></filter></svg>
      <div class="pv" bind:this={box} onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up} role="presentation">
        <div class="layer"><Art {g} full pos="55% 40%" /></div>
        <div class="layer" style:clip-path="inset(0 0 0 {split}%)">
          <div class="fx" style:filter={pv.filter}><Art {g} full pos="55% 40%" /></div>
          {#if pv.bloom > 0}<div class="fx glow" style:opacity={pv.bloom * 0.7}><Art {g} full pos="55% 40%" /></div>{/if}
          {#if pv.vig > 0}<div class="ov" style:background="radial-gradient(ellipse at center, transparent {Math.round(62 - pv.vig * 22)}%, rgba(0,0,0,{(0.25 + pv.vig * 0.65).toFixed(2)}) 100%)"></div>{/if}
          {#if pv.grain > 0}<div class="ov grain" style:background-image={GRAIN} style:opacity={(pv.grain * 0.5).toFixed(2)}></div>{/if}
          {#if pv.scan > 0}<div class="ov" style:background="repeating-linear-gradient(to bottom, rgba(0,0,0,{(pv.scan * 0.32).toFixed(2)}) 0 1px, transparent 1px 3px)"></div>{/if}
        </div>
        <span class="chip l">{tr('Without')}</span><span class="chip r">{tr('With')}</span>
        <button class="split" style:left="{split}%" data-f data-adj aria-label={tr('Before and after divider')} onadjust={nudge}><i></i></button>
      </div>
      <div class="cap">{tr('A preview on the game\'s picture. The game itself can look a little different.')}</div>
    </div>

    {#each SLIDERS as s (s.k)}
      <Row label={tr(s.label)} desc={tr(s.desc)} kind="slider" pct={pctOf(s)} onchange={v => slide(s, +v)} />
    {/each}

    {#if st.platform === 'windows'}
      <div class="sub">{tr('ReShade')}</div>
      <Row label={tr('This game draws with')} desc={st.how === 'text' || st.how === 'folder' ? tr('Found by looking inside the game files. If no effect shows, try the other choice.') : ''} kind="info" value={(st.apis.join(', ') || tr('Unknown')) + (st.bits ? ' · ' + st.bits + '-bit' : '')} />
      {#if st.installed}
        <Row label={tr('ReShade is installed')} desc={tr('Version') + ' ' + st.version + ' · ' + st.installed_dll + (st.backup ? ' · ' + tr('The file that was here before is kept as a backup.') : '')} kind="info" value={tr('Installed')} />
        <Row label={tr('Press Home in the game')} desc={tr('Opens the ReShade overlay. Your look is loaded automatically.')} kind="info" value="" />
        {#if !st.shaders}<Row label={tr('Standard shaders')} desc={tr('Downloads the free reshade-shaders pack from GitHub (about 60 KB) into the game folder, for more effects in the overlay.')} kind="button" value={busy === 'shaders' ? tr('Looking…') : tr('Download')} onclick={shaders} />{/if}
        <Row label={tr('Uninstall ReShade')} desc={tr('Removes exactly the files Obsydyn added and puts a backed up file back.')} kind="button" danger value={busy === 'uninstall' ? tr('Looking…') : tr('Uninstall')} onclick={uninstall} />
      {:else if ask}
        <div class="warn calm">{tr('Obsydyn downloads ReShade from reshade.me (about 4 MB) and puts these files into the game folder:')} {st.dll}, ReShade.ini, ReShadePreset.ini, reshade-shaders. {st.other_dll ? tr('A different file with this name is already there. It is kept as a backup and put back when you uninstall.') + ' ' : ''}{tr('Do not use it in online games. Obsydyn does not install it next to anti-cheat.')}</div>
        <Row label={tr('Yes, install ReShade')} kind="button" value={busy === 'install' ? tr('Looking…') : tr('Install')} onclick={install} />
        {#if st.dlls.length > 1}<Row label={tr('Replaces')} kind="cycle" value={dll} options={st.dlls.map(d => ({ v: d, l: d }))} onchange={v => (pickDll = String(v))} />{/if}
        <Row label={tr('No, leave the game alone')} kind="button" value={tr('Cancel')} onclick={() => (ask = false)} />
      {:else}
        <Row label={tr('Install ReShade')} desc={tr('Needed so the look shows in this game. Asks first. Nothing is changed before you say yes.')} kind="button" value={tr('Install')} onclick={() => (ask = true)} />
      {/if}
    {:else if !st.vkbasalt}
      <div class="warn calm">{tr('vkBasalt is not installed on this PC. Install it in Settings, Extras, or with your system\'s package manager (on Bazzite it is part of the system), then start the game again.')}</div>
    {:else}
      <Row label={tr('vkBasalt is ready')} desc={tr('Starts with the game, also through Proton. Press Home in the game to switch the look off and on.')} kind="info" value={tr('Ready')} />
    {/if}
  {/if}
</div>

<style>
  .x { display: flex; flex-direction: column; gap: 12px; }
  .sub { font-size: 0.9375rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--faint); margin: 18px 4px 2px; }
  .note { margin: 0 4px; font-size: 1rem; color: var(--faint); }
  .warn { margin: 0 4px; padding: 14px 18px; border-radius: 18px; font-size: 1rem; line-height: 1.45; color: #ffb8b8; background: rgba(255, 90, 90, 0.1); border: 1px solid rgba(255, 120, 120, 0.25); }
  .warn.calm { color: var(--faint); background: rgba(255, 255, 255, 0.05); border-color: rgba(255, 255, 255, 0.1); }
  .pvwrap { margin: 4px 4px 8px; display: flex; flex-direction: column; gap: 8px; }
  .pv { position: relative; aspect-ratio: 16 / 9; width: min(100%, 640px); border-radius: 22px; overflow: hidden; background: #05060a; box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.1); touch-action: none; cursor: ew-resize; user-select: none; }
  .layer { position: absolute; inset: 0; }
  .fx { position: absolute; inset: 0; }
  .glow { filter: blur(16px) brightness(1.5) contrast(1.4); mix-blend-mode: screen; }
  .ov { position: absolute; inset: 0; pointer-events: none; }
  .grain { background-size: 160px 160px; mix-blend-mode: overlay; }
  .chip { position: absolute; top: 12px; padding: 4px 12px; border-radius: 999px; font-size: 0.8125rem; font-weight: 600; letter-spacing: 0.04em; color: rgba(255, 255, 255, 0.92); background: rgba(10, 12, 20, 0.55); pointer-events: none; }
  .chip.l { left: 12px; } .chip.r { right: 12px; }
  .split { position: absolute; top: 10px; bottom: 10px; width: 44px; margin-left: -22px; padding: 0; border: 0; background: transparent; display: grid; place-items: center; cursor: ew-resize; }
  .split i { display: block; width: 3px; height: 100%; border-radius: 2px; background: rgba(255, 255, 255, 0.9); box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.25); }
  .split:focus { box-shadow: none; } /* the wider line is the focus mark: a ring as tall as the picture would be cut by it */
  .split:focus-visible i, .split:focus i { width: 5px; box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.35); }
  .cap { font-size: 0.875rem; color: var(--faint); line-height: 1.4; }
  @media (prefers-reduced-motion: reduce) { .split i { transition: none; } }
</style>
