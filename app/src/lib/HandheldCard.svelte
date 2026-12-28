<script lang="ts">
  // On a handheld (Steam Deck, ROG Ally, Legion Go): the power level of this game with what it usually means in
  // watts on this device, the battery, and a nudge to the saver level when the battery runs low.
  // The level is the game's power profile (the same as in Display): Obsydyn does not write chip power limits.
  import Row from './Row.svelte'
  import { gs, setG } from './state.svelte'
  import { tr, tf, raw } from './lang.svelte'
  import { api } from './api'
  import { st } from './start.svelte'
  import type { HandLevel } from './w3atypes'
  let { g }: { g: { id: string } } = $props()

  let levels = $state<HandLevel[]>([])
  let avail = $state<string[]>([])
  const key = $derived('perf:' + g.id)
  const prof = $derived<Record<string, any>>((() => { try { return JSON.parse(gs(key, '{}')) } catch { return {} } })())
  const cur = $derived<string>(prof.power ?? '')
  const bat = $derived(st.battery)
  const low = $derived(!!bat && !bat.charging && bat.pct <= 25 && cur !== 'saver')
  const NAME: Record<string, string> = { saver: 'Saver', balanced: 'Balanced', performance: 'Performance' }
  const watts = (l: HandLevel) => (l.watts[0] === l.watts[1] ? l.watts[0] : l.watts[0] + ' to ' + l.watts[1]) + ' W'

  $effect(() => {
    const m = st.model
    if (!m) { levels = []; return }
    api.handheldLevels(m).then(v => (levels = v)).catch(() => {})
    api.perfInfo().then(i => (avail = i.power_options)).catch(() => {})
  })
  async function set(v: string) {
    const n: Record<string, any> = { ...prof, power: v }
    if (!v) delete n.power
    const empty = !n.hud && !n.cap && !n.hz && !n.power && !n.vol && !n.out && !n.hdr
    await setG(key, empty ? '' : JSON.stringify(n))
  }
  const opts = $derived([{ v: '', l: tr('Like all games') }, ...levels.filter(l => !avail.length || avail.includes(l.id)).map(l => ({ v: l.id, l: tr(NAME[l.id]) + ' · ' + watts(l) }))])
</script>

{#if st.model && levels.length}
  <div class="sub">{raw(st.model)}</div>
  {#if bat}<Row label="Battery" desc={bat.charging ? 'Charging' : 'On battery'} kind="info" value={bat.pct + '%'} bar={bat.pct / 100} />{/if}
  <Row label="Power level" desc={tf('For this game, while it runs. The watts are what this level usually means on a {0}; the exact limit is set by the device.', raw(st.model))} kind="cycle" value={cur} options={opts} onchange={v => set(String(v))} />
  {#if low}<Row label="Battery is low" desc="The saver level makes it last longer." kind="button" value="Use saver" onclick={() => set('saver')} />{/if}
{/if}

<style>
  .sub { display: flex; align-items: center; gap: 14px; font-size: 0.9375rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--faint); margin: 18px 4px 2px; }
</style>
