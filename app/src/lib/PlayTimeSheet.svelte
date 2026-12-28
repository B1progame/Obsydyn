<script lang="ts">
  // A game's play time: the total, where its parts come from, the hours typed in by hand and, for an Epic game,
  // Obsydyn's own Epic sign-in. Opened from the game page and from the game's play details.
  import { untrack } from 'svelte'
  import AskText from './AskText.svelte'
  import Icon from './Icon.svelte'
  import { api } from './api'
  import { app, pid, setP, toast, loadPlay, playTotal, priorSecs } from './state.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { hoursText } from './playtime'
  import { epicHours } from './epichours.svelte'
  import { duration } from './i18n'
  import { tr, tf, raw, locale } from './lang.svelte'
  import type { Game } from './types'

  let { g, onclose }: { g: Game; onclose: () => void } = $props()
  const year = new Date().getFullYear()
  let asking = $state(false)
  let epic = $state(false)
  const total = $derived(playTotal(g))
  const imported = $derived(app.imported[g.id])
  const own = $derived(app.own[g.id] ?? 0)
  const prior = $derived(priorSecs(g))
  const text = (s: number) => hoursText(s, duration)

  // over the whole screen, not inside the page or list that opened it
  function toStage(node: HTMLElement) {
    document.querySelector('.stage')?.appendChild(node)
    return { destroy: () => node.remove() }
  }

  // back closes this sheet first, also when it lies over an overlay (the play details) or over the game page
  const from = document.activeElement as HTMLElement | null
  $effect(() => {
    // read once: a card that comes up over the sheet must not move the sheet's Circle to itself
    const top = untrack(() => app.ov[app.ov.length - 1] ?? '_page')
    const before = backHandlers[top]
    backHandlers[top] = onclose
    const first = setTimeout(() => focusFirst('.pt [data-f]'), 60)
    return () => {
      // closed before that: it would take the selection away from the button that opened the sheet
      clearTimeout(first)
      if (before) backHandlers[top] = before
      else delete backHandlers[top]
      setTimeout(() => { if (from?.isConnected) from.focus() }, 30)
    }
  })
  $effect(() => {
    const who = pid()
    if (g.source !== 'epic' || who == null || app.ps['import_playtime'] === 'off') { epic = false; return }
    Promise.all([api.accountData(who), api.epicAccount()]).then(([d, name]) => (epic = d.mine && !name)).catch(() => {})
  })
  $effect(() => {
    let off: (() => void) | undefined, gone = false
    api.onEpic((name) => { if (name !== null) epic = false }).then(u => (gone ? u?.() : (off = u))).catch(() => {})
    return () => { gone = true; off?.() }
  })
</script>

<div class="over" use:toStage>
<div class="pt lg-scrim" role="dialog" aria-modal="true" aria-label={tr('Play time')}>
  <div class="panel lg" data-ov>
    <div class="lg-title">{tr('Play time')}</div>
    <div class="lg-sub">{raw(g.title)}</div>
    <div class="totals">
      <div><span>{tr('All time')}</span><b>{text(total)}</b></div>
      <div><span>{tf('In {0}', year)}</span><b>{text(app.year[g.id] ?? 0)}</b></div>
    </div>
    {#if app.yearSince}<p class="muted">{tf('{0} is recorded since {1}. Earlier play is only part of the all-time figure.', year, new Date(app.yearSince * 1000).toLocaleDateString(locale()))}</p>{/if}
    <dl>
      {#if imported}<div><dt>{tf('from {0}', imported.from === 'your worlds' ? tr('your worlds') : raw(imported.from))}</dt><dd>{text(imported.secs)}</dd></div>{/if}
      <div><dt>{tr('Counted by Obsydyn')}</dt><dd>{text(own)}</dd></div>
      {#if prior > 0}<div><dt>{tr('Entered by hand')}</dt><dd>{text(prior)}</dd></div>{/if}
    </dl>
    {#if imported}<p class="muted">{tr('Nothing is counted twice: the larger figure is the total.')}</p>{/if}
    {#if epicHours.fetching && g.source === 'epic' && imported?.from !== 'Epic'}<p class="muted" role="status">{tr('Fetching your hours from Epic…')}</p>{/if}
    {#if epic}
      <p class="muted">{tr("Epic keeps your play time on its server. Sign in on Epic's own page to show it here, or enter your hours once.")}</p>
      <button class="lg-pill" data-f onclick={() => api.epicSignin().catch(e => toast(String(e)))}><Icon name="user" size={24} />{tr('Sign in to Epic')}</button>
    {/if}
    <button class="lg-pill" data-f onclick={() => (asking = true)}><Icon name="clock" size={24} />{tr('Hours played before Obsydyn')}</button>
    <div class="foot"><button class="lg-pill pri" data-f onclick={onclose}><Icon name="check" size={24} />{tr('Done')}</button></div>
  </div>
</div>
{#if asking}<AskText title="Hours played before Obsydyn" desc="For time no launcher on this PC knows. Entered by hand, counted in the total, never in months or Wrapped. Leave empty to remove." value={prior ? String(Math.round(prior / 360) / 10) : ''} placeholder="For example 12.5" onsave={v => { const h = parseFloat(v.replace(',', '.')); setP('prior:' + g.id, h > 0 && h < 100000 ? String(Math.round(h * 3600)) : '') }} onclose={() => (asking = false)} />{/if}
</div>

<style>
  .over { display: contents; }
  .pt { position: absolute; inset: 0; z-index: 75; display: flex; align-items: center; justify-content: center; padding: 24px; }
  .panel { width: min(680px, 1804.8px); max-height: 972px; overflow-y: auto; padding: 32px; display: flex; flex-direction: column; gap: 14px; }
  .totals { display: flex; gap: 48px; }
  .totals div { display: flex; flex-direction: column; gap: 2px; color: var(--faint); }
  .totals b { font-size: 2.25rem; color: var(--ink); font-weight: 700; }
  dl { margin: 0; display: flex; flex-direction: column; gap: 8px; }
  dl div { display: flex; justify-content: space-between; gap: 24px; color: var(--faint); }
  dd { margin: 0; color: var(--ink); font-weight: 600; }
  p { margin: 0; }
  .panel button { align-self: flex-start; }
  .foot { display: flex; justify-content: flex-end; margin-top: 8px; }
</style>
