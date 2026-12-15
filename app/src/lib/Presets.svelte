<script lang="ts">
  // Display and sound presets: "TV", "Headset", "Monitor". Each keeps the sound output and the screen
  // mode it was saved with; one press applies both.
  import Row from './Row.svelte'
  import { gs, setG, toast } from './state.svelte'
  import { tr } from './lang.svelte'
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
    toast(tr(name) + ': ' + tr('saved with the sound and screen as they are now'))
  }
  async function apply(p: Preset) {
    try { toast(tr(await api.presetApply({ audio: p.audio || null, w: p.w, h: p.h, hz: p.hz }))) } catch (e) { toast(String(e)) }
  }
  const remove = (p: Preset) => save(list.filter(x => x.id !== p.id))
  const desc = (p: Preset) => [p.audioName, p.w ? `${p.w} x ${p.h}, ${p.hz} Hz` : ''].filter(Boolean).join(' · ') || tr('Screen and sound as they were')
</script>

{#each list as p (p.id)}
  <Row label={p.name} desc={desc(p)} icon={p.icon} kind="button" value="Use" onclick={() => apply(p)} />
{/each}
{#if free}<Row label={`Save this as "${free}"`} desc={`${current?.[1] ?? 'This sound output'}${disp?.current ? ` · ${disp.current.w} x ${disp.current.h}, ${disp.current.hz} Hz` : ''}`} kind="button" value="Save" onclick={() => add(free)} />{/if}
{#if list.length}<Row label="Remove the last one" kind="button" value="Remove" onclick={() => remove(list[list.length - 1])} />{/if}
<div class="note">{tr(aud && !aud.outputs.length ? 'The screen mode is saved. Switching the sound output works on Linux; on Windows choose it in Sound settings.' : 'Set the sound and screen the way you want, then save them here.')}</div>

<style>
  .note { font-size: 1.0625rem; color: var(--dim); line-height: 1.45; padding: 4px 18px 10px; }
</style>
