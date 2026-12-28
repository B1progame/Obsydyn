<script lang="ts">
  // The play time among a game page's facts: quiet, and the way into its sheet.
  import PlayTimeSheet from './PlayTimeSheet.svelte'
  import { api } from './api'
  import { app, pid, profile, playTotal } from './state.svelte'
  import { hoursText } from './playtime'
  import { duration, t } from './i18n'
  import { tr, tf, raw } from './lang.svelte'
  import type { Game } from './types'

  let { g }: { g: Game } = $props()
  let open = $state(false)
  let epic = $state(false)
  const from = $derived(app.from[g.id] && playTotal(g) === app.secs[g.id] ? app.from[g.id] : '')

  $effect(() => {
    const who = pid()
    open; app.from[g.id]
    if (g.source !== 'epic' || app.imported[g.id] || who == null || app.ps['import_playtime'] === 'off') { epic = false; return }
    Promise.all([api.accountData(who), api.epicAccount()]).then(([d, name]) => (epic = d.mine && !name)).catch(() => {})
  })
</script>

<button class="time plain" data-f data-time onclick={() => (open = true)}>
  <b>{hoursText(playTotal(g), duration)}</b>
  <span>{t('played')} · {from ? tf('from {0}', from === 'your worlds' ? tr('your worlds') : raw(from)) : profile()?.name}</span>
  {#if epic}<span class="get">{tr('Get time from Epic')}</span>{/if}
</button>
{#if open}<PlayTimeSheet {g} onclose={() => (open = false)} />{/if}

<style>
  /* looks like the facts beside it; the pull outwards keeps its text on their line while the focus ring has room */
  .time { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; margin: -8px -12px; padding: 8px 12px; border-radius: 14px; white-space: nowrap; text-align: left; font-size: 1.0625rem; color: var(--faint); font-weight: 550; }
  .time b { font-size: 1.375rem; color: var(--ink); font-weight: 650; }
  .get { text-decoration: underline; text-underline-offset: 3px; }
</style>
