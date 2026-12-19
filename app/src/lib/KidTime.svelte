<script lang="ts">
  // Time codes for children: a parent makes a code (minutes, one game or any, how long it stays valid), the child types it
  // on the TV. Also the lock and the running time. Opens with the parent PIN; the codes are kept only as hashes.
  import Icon from './Icon.svelte'
  import Row from './Row.svelte'
  import { closeOv, openOv, toast } from './state.svelte'
  import { api, type KtView } from './api'
  import { askParent, lockText } from './parent.svelte'
  import { ktRefresh, ktLeft, minutesText } from './kidstate.svelte'
  import { groupCode } from './kidcode'
  import { backHandlers, focusFirst } from './nav'
  import { locale, tr, tf, raw } from './lang.svelte'
  import { pairs } from './Opt'
  import { onMount } from 'svelte'

  let pin = $state<string | null>(null)
  let v = $state<KtView | null>(null)
  let minutes = $state('30')
  let game = $state('')
  let ttl = $state('1440')
  let made = $state('')
  let busy = $state(false)

  onMount(async () => {
    const p = await askParent(tr('Parent PIN'))
    if (p === null) { closeOv('kidtime'); return }
    pin = p
    await load()
    setTimeout(() => focusFirst('[data-default]'), 80)
  })
  async function load() { v = await api.ktState(true); ktRefresh() }
  $effect(() => { backHandlers.kidtime = () => closeOv('kidtime'); return () => { delete backHandlers.kidtime } })

  const when = (t: number) => new Date(t * 1000).toLocaleString(locale(), { weekday: 'short', hour: '2-digit', minute: '2-digit' })
  const gameOpts = $derived(pairs([['', 'Any game'], ...(v?.games ?? []).slice().sort((a, b) => a[1].localeCompare(b[1])).map(g => [g[0], g[1]] as [string, string])]))
  const left = $derived(v?.session ? ktLeft() : null)

  async function make() {
    if (busy) return
    busy = true
    try {
      const r = await api.ktCreate(parseInt(minutes), game || null, parseInt(ttl), pin ?? undefined)
      if (!r.ok) { toast(lockText({ ok: false, locked: r.locked, left: r.left }) || tr(r.error) || tr('Wrong PIN')); return }
      made = r.code
      await load()
    } finally { busy = false }
  }
  async function revoke(id: string) {
    const r = await api.ktRevoke(id, pin ?? undefined)
    if (!r.ok) toast(lockText({ ok: false, locked: r.locked, left: r.left }) || tr('Wrong PIN'))
    await load()
  }
  async function endNow() { const r = await api.ktUnlock(pin ?? undefined, false); if (r.ok) { toast(tr('The limit was removed.'), 3600, 'family'); await load() } }
  async function lockNow() { const r = await api.ktLock(pin ?? undefined); if (r.ok) { await load(); closeOv('kidtime') } }
</script>

{#if pin !== null && v}
  <div class="kt lg-scrim" role="dialog" aria-modal="true" aria-label={tr('Time codes')}>
    <div class="card lg" data-ov>
      <header><span class="mk lg-orb"><Icon name="clock" size={44} /></span><div><div class="eyebrow">{tr('Family')}</div><h1>{tr('Time codes')}</h1></div></header>
      {#if !v.parent}
        <p class="empty">{tr('Time codes need a parent PIN, so a child cannot make one. Set a PIN for the family manager first, in Settings, Family.')}</p>
      {/if}

      {#if v.session}
        <section class="state" aria-label={tr('Running time')}>
          <div><b>{v.session.game ? raw(v.session.title) : tr('Any game')}</b><span>{left !== null ? tf('{0} left', minutesText(left)) : tf('{0} once the game starts', minutesText(v.session.secs))}</span></div>
          <button class="lg-pill" data-f onclick={endNow}>{tr('Remove the limit')}</button>
        </section>
      {:else if v.locked}
        <section class="state" aria-label={tr('Locked')}>
          <div><b>{tr('The console is locked')}</b><span>{tr('Games stay closed until a time code or the parent PIN.')}</span></div>
          <button class="lg-pill" data-f onclick={endNow}>{tr('Unlock')}</button>
        </section>
      {/if}

      <section aria-label={tr('New code')}>
        <div class="sub">{tr('New code')}</div>
        <Row label="Play time" desc="How long the child may play once the game has started." kind="cycle" value={minutes} options={pairs([['15', '15 minutes'], ['30', '30 minutes'], ['45', '45 minutes'], ['60', '1 hour'], ['90', '1 hour 30 minutes'], ['120', '2 hours']])} onchange={x => (minutes = String(x))} />
        <Row label="Game" desc="One game, or any game in the library." kind="cycle" value={game} options={gameOpts} onchange={x => (game = String(x))} />
        <Row label="Valid for" desc="An unused code stops working after this." kind="cycle" value={ttl} options={pairs([['60', '1 hour'], ['1440', '1 day'], ['4320', '3 days'], ['10080', '7 days']])} onchange={x => (ttl = String(x))} />
        {#if made}
          <div class="code" role="status" aria-live="polite"><span class="big">{groupCode(made)}</span><span class="hint">{tr('Shown once. It works one time, and only until it expires.')}</span></div>
        {/if}
        <div class="acts"><button class="lg-pill pri" data-f data-default disabled={!v.parent || busy} onclick={make}><Icon name="plus" size={22} />{made ? tr('Make another code') : tr('Make a code')}</button></div>
      </section>

      <section aria-label={tr('Open codes')}>
        <div class="sub">{tr('Open codes')}</div>
        {#each v.codes as c (c.id)}
          <div class="line"><span>{minutesText(c.minutes * 60)}, {c.game ? raw(c.title) : tr('any game')}<small>{tf('valid until {0}', when(c.expires))}</small></span><button class="lg-pill sm" data-f onclick={() => revoke(c.id)} aria-label={tr('Remove this code')}><Icon name="x" size={20} /></button></div>
        {:else}<div class="line dim">{tr('No open codes.')}</div>{/each}
      </section>

      <div class="acts wrap">
        <button class="lg-pill" data-f onclick={() => { closeOv('kidtime'); openOv('wakeup') }}>{tr('Voice and wake-up')}</button>
        {#if !v.locked}<button class="lg-pill" data-f onclick={lockNow}>{tr('Lock the console now')}</button>{/if}
        <button class="lg-pill" data-f onclick={() => closeOv('kidtime')}>{tr('Close')}</button>
      </div>
    </div>
  </div>
{/if}

<style>
  .kt { z-index: 82; }
  .card { width: 960px; max-height: 960px; overflow: auto; padding: 40px 52px; display: flex; flex-direction: column; gap: 20px; }
  header { display: flex; align-items: center; gap: 24px; }
  .mk { --s: 84px; border-radius: 26px; color: #fff; display: grid; place-items: center; }
  .eyebrow { font-size: 0.875rem; font-weight: 750; letter-spacing: 0.16em; text-transform: uppercase; color: color-mix(in srgb, var(--ac) 70%, #fff); }
  h1 { font-size: 2.25rem; font-weight: 760; }
  .sub { font-size: 0.9375rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--dim); margin: 6px 0 12px; }
  .empty { font-size: 1.25rem; color: var(--dim); }
  .state { display: flex; align-items: center; justify-content: space-between; gap: 24px; padding: 18px 24px; border-radius: 24px; background: rgba(255, 255, 255, 0.06); box-shadow: inset 0 0 0 1px var(--line); }
  .state b { display: block; font-size: 1.375rem; }
  .state span { color: var(--dim); font-size: 1.0625rem; }
  .code { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 18px 0 10px; }
  .big { font-size: 3.5rem; font-weight: 780; letter-spacing: 0.12em; font-variant-numeric: tabular-nums; }
  .hint { color: var(--dim); font-size: 1rem; }
  .line { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 9px 4px; font-size: 1.125rem; border-bottom: 1px solid var(--line); }
  .line small { display: block; color: var(--dim); font-size: 0.9375rem; }
  .line.dim { color: var(--dim); }
  .acts { display: flex; gap: 14px; margin-top: 8px; }
  .acts.wrap { flex-wrap: wrap; }
  .acts :global(.lg-pill), .state :global(.lg-pill) { height: 64px; padding: 0 28px; font-size: 1.1875rem; }
  .lg-pill.sm { height: 48px; width: 48px; padding: 0; display: grid; place-items: center; }
  .acts :global(.lg-pill:disabled) { opacity: 0.45; }
  section :global(.srow) { margin-bottom: 8px; }
</style>
