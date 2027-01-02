<script lang="ts">
  // Family: the daily limit counts what Obsydyn sees. While it is closed only the background recorder sees games,
  // so the switch for it stands next to the limit as long as the recorder is off.
  import Row from './Row.svelte'
  import { api } from './api'
  import { app, gs, pv, toast } from './state.svelte'
  import { tr } from './lang.svelte'

  const set = (v: string) => v !== '' && v !== 'off'
  const limited = $derived(pv('limit_wd', '') === 'true' ? [0, 1, 2, 3, 4, 5, 6].some(d => set(pv('limit_d' + d, ''))) : set(pv('limit', 'off')))
  async function on() {
    try { await api.recorderSet(true); app.g['recorder'] = 'on'; toast(tr('Games now count while Obsydyn is closed too')) } catch (e) { toast(String(e)) }
  }
</script>

{#if limited && gs('recorder', '') !== 'on'}
  <Row label="Count games while Obsydyn is closed" desc="Right now the limit only counts games while Obsydyn is open. This turns on the recorder in the background. A game that is started without Obsydyn is counted, but not closed." kind="button" value="Turn on" onclick={on} />
{/if}
