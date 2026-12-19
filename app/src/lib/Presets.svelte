<script lang="ts">
  // Display and sound presets: "TV", "Headset", "Monitor". Each keeps the sound output and the screen
  // mode it was saved with; one press applies both.
  import Row from './Row.svelte'
  import Icon from './Icon.svelte'
  import { gs, setG, toast } from './state.svelte'
  import { tr, tf } from './lang.svelte'
  import { api, type Preset, type AudioInfo, type DisplayInfo } from './api'

  let aud = $state<AudioInfo | null>(null)
  let disp = $state<DisplayInfo | null>(null)
  api.audioInfo().then(a => (aud = a)).catch(() => {})
  api.displayInfo().then(d => (disp = d)).catch(() => {})
  const list = $derived<Preset[]>((() => { try { return JSON.parse(gs('presets', '[]')) } catch { return [] } })())
  const save = (l: Preset[]) => setG('presets', JSON.stringify(l))
  const NAMES = ['TV', 'Headset', 'Monitor', 'Speakers']
  const ICONS: Record<string, string> = { TV: 'tv', Headset: 'headset', Monitor: 'monitor', Speakers: 'volume' }
  const free = $derived(NAMES.find(n => !list.some(p => p.name === n)))
  const current = $derived(aud?.outputs.find(o => o[2]))

  async function add(name: string) {
    const m = disp?.current
    const p: Preset = { id: String(Date.now()), name, icon: ICONS[name] ?? 'monitor', audio: current?.[0] ?? '', audioName: current?.[1] ?? '', w: m?.w ?? 0, h: m?.h ?? 0, hz: m?.hz ?? 0 }
    await save([...list, p])
    toast(tf('{0}: saved with the sound and screen as they are now', name))
  }
  async function apply(p: Preset) {
    try { toast(tr(await api.presetApply({ audio: p.audio || null, w: p.w, h: p.h, hz: p.hz }))) } catch (e) { toast(String(e)) }
  }
  const remove = (p: Preset) => save(list.filter(x => x.id !== p.id))
  const desc = (p: Preset) => [p.audioName, p.w ? `${p.w} x ${p.h}, ${p.hz} Hz` : ''].filter(Boolean).join(' · ') || tr('Screen and sound as they were')
</script>

<div class="now lg-inset quiet">
  <div class="cap lg-cap">{tr('Right now')}</div>
  <div class="nl">{current?.[1] ?? tr('This sound output')}</div>
  <div class="nd">{disp?.current ? `${disp.current.w} x ${disp.current.h}, ${disp.current.hz} Hz` : tr('Screen and sound as they were')}</div>
</div>
{#if list.length}
  <div class="tiles">
    {#each list as p (p.id)}
      <button class="tile lg-inset" data-f onclick={() => apply(p)}>
        <span class="ti"><Icon name={p.icon} size={34} /></span>
        <span class="tn">{p.name}</span>
        <span class="td">{desc(p)}</span>
        <span class="tu">{tr('Use')}</span>
      </button>
    {/each}
  </div>
{/if}
{#if free}<Row label={`Save this as "${free}"`} desc="Keeps the sound output and screen mode as they are now" kind="button" value="Save" onclick={() => add(free)} />{/if}
{#if list.length}<Row label="Remove the last one" kind="button" value="Remove" onclick={() => remove(list[list.length - 1])} />{/if}
<div class="note">{tr(aud && !aud.outputs.length ? 'The screen mode is saved. Switching the sound output works on Linux; on Windows choose it in Sound settings.' : 'Set the sound and screen the way you want, then save them here.')}</div>

<style>
  .now { border-radius: 30px; padding: 24px 32px; display: flex; flex-direction: column; gap: 6px; }
  .nl { font-size: 2rem; font-weight: 720; letter-spacing: -0.015em; }
  .nd { font-size: 1.25rem; color: var(--dim); }
  .tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 12px; }
  .tile { text-align: left; border-radius: 30px; padding: 22px 26px; display: flex; flex-direction: column; gap: 6px; min-width: 0; }
  .ti { width: 56px; height: 56px; border-radius: 18px; display: grid; place-items: center; background: rgba(255, 255, 255, 0.09); margin-bottom: 8px; }
  .tile:focus .ti { background: rgba(10, 12, 20, 0.08); }
  .tn { font-size: 1.5rem; font-weight: 700; }
  .td { font-size: 1.0625rem; color: var(--dim); overflow-wrap: anywhere; }
  .tu { margin-top: 8px; font-size: 1.0625rem; font-weight: 650; }
  .tile:focus .td { color: var(--lg-sub); }
  .note { font-size: 1.0625rem; color: var(--dim); line-height: 1.45; padding: 4px 18px 10px; }
</style>
