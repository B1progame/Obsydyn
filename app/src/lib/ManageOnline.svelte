<script lang="ts">
  // The parents' side, in Settings, Profiles: one clear switch per child, open or locked, behind the parent PIN.
  import { tick } from 'svelte'
  import Row from './Row.svelte'
  import Icon from './Icon.svelte'
  import { pairs } from './Opt'
  import { tr, tf, raw, locale } from './lang.svelte'
  import { askParent } from './parent.svelte'
  import { errorText } from './online.svelte'
  import * as m from './manage.svelte'

  let list = $state<m.Child[]>([])
  let cur = $state<{ child: m.Child; pin: string; view: m.Managed } | null>(null)
  let until = $state<'open' | 'today' | 'time'>('open')
  let time = $state('18:00')
  let finer = $state(false)
  let sure = $state(false)
  let busy = $state(false)
  let error = $state('')

  const load = () => m.children().then(l => (list = l)).catch(() => {})
  $effect(() => { load() })

  const UNTIL = pairs([['open', 'Until I open it'], ['today', 'For today'], ['time', 'Until a time']])
  const TIMES = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`)
  const REASON: Record<string, string> = { insult: 'Insults or bullying', threat: 'Threat or blackmail', contact: 'Unwanted contact', content: 'Harmful pictures or content', other: 'Something else' }
  const stamp = (at: number) => new Date(at).toLocaleString(locale(), { weekday: 'short', hour: '2-digit', minute: '2-digit' })
  const s = $derived(cur?.view.server ?? null)

  async function run(f: () => Promise<void>) {
    busy = true; error = ''
    try { await f() } catch (e) { error = errorText(e) }
    busy = false
  }
  // "Stop managing" swaps its own buttons, and stopping takes the card away: the focus is carried along each time
  let from: HTMLElement | null = null
  async function ask(v: boolean) { sure = v; await tick(); document.querySelector<HTMLElement>(v ? '.st [data-stay]' : '.st [data-stop]')?.focus() }
  async function show(child: m.Child) {
    from = document.activeElement as HTMLElement
    const pin = await askParent('Parent PIN', child.profile)
    if (pin === null) return
    finer = false; sure = false; cur = null
    await run(async () => { cur = { child, pin, view: await m.open(child.profile, pin) } })
  }
  const reload = () => run(async () => { if (cur) cur.view = await m.open(cur.child.profile, cur.pin) })
  const apply = (c: m.Change) => run(async () => {
    if (!cur) return
    const server = await m.change(cur.child.profile, cur.pin, c)
    cur.view = { ...cur.view, server, bedtime: c.bedtime ?? cur.view.bedtime }
  })
  const lock = () => apply({ locked: true, for: until, ...(until === 'time' ? { time } : {}) })
  const askAccount = () => run(async () => { if (!cur) return; await m.ask(cur.child.profile, cur.pin); cur.view = await m.open(cur.child.profile, cur.pin); load() })
  const stop = () => run(async () => { if (!cur) return; await m.end(cur.child.profile, cur.pin); cur = null; load(); await tick(); if (from?.isConnected) from.focus() })
</script>

{#if list.length}
  <div class="sub">{tr('Online for children')}</div>
  {#each list as c (c.profile)}
    <Row label={raw(c.name)} desc="Lock and unlock their Obsydyn Online account, on all their devices" kind="button" value={cur?.child.profile === c.profile ? 'Close' : 'Open'} onclick={() => (cur?.child.profile === c.profile ? (cur = null) : show(c))} />
    {#if cur?.child.profile === c.profile}
      <div class="mo lg-inset quiet">
        {#if cur.view.state === 'unlinked'}
          <p>{tr('This profile has no account linked. Sign in to Obsydyn Online with it first.')}</p>
        {:else if cur.view.state === 'ask'}
          <p>{tr('Switching this on asks the account itself. It has to agree on the website, signed in to that account.')}</p>
          <p>{tr('You can then lock and unlock it. You do not see messages or the friend list through this.')}</p>
          <div class="row"><button class="lg-pill sm pri" data-f data-default disabled={busy} onclick={askAccount}>{tr('Switch on')}</button></div>
        {:else if cur.view.state === 'waiting'}
          <p>{tr('Waiting for the yes on the website. Open it signed in to that account; the request is valid for ten minutes.')}</p>
          <div class="row">
            <button class="lg-pill sm pri" data-f data-default disabled={busy} onclick={reload}>{tr('Check again')}</button>
            <button class="lg-pill sm" data-f disabled={busy} onclick={askAccount}>{tr('Ask again')}</button>
          </div>
        {:else if s}
          <p class="acct" data-raw>{s.displayName} · @{s.username}</p>
          {#if cur.view.other}<p class="err" role="alert">{tf('This profile is now signed in to another account, @{0}. It is not locked. Stop managing, then switch on again.', raw(cur.view.other))}</p>{/if}
          <div class="switch" role="group" aria-label="Online">
            <button class="side" class:on={!s.locked} data-f data-default aria-pressed={!s.locked} disabled={busy} onclick={() => apply({ locked: false })}><Icon name="check" size={24} />{tr('Online: open')}</button>
            <button class="side lock" class:on={s.locked} data-f aria-pressed={s.locked} disabled={busy} onclick={lock}><Icon name="key" size={24} />{tr('Online: locked')}</button>
          </div>
          <p role="status">
            {#if !s.locked}{tr('Chats, calls and parties work.')}
            {:else if s.opensAt}{tf('Locked. Opens again {0}.', stamp(s.opensAt))}
            {:else}{tr('Locked until you open it.')}{/if}
          </p>
          <Row label="How long a lock lasts" kind="cycle" value={until} options={UNTIL} onchange={(v) => (until = v as typeof until)} />
          {#if until === 'time'}<Row label="Locked until" kind="cycle" value={time} options={TIMES.map(t => ({ v: t, l: raw(t) }))} onchange={(v) => (time = String(v))} />{/if}
          {#if cur.view.has_bedtime || cur.view.bedtime}
            <Row label="Bedtime locks online too" desc="The bedtime of this profile, also on their phone and while this PC is off" kind="toggle" on={cur.view.bedtime} onchange={(v) => apply({ bedtime: !!v })} />
          {/if}
          <div class="row"><button class="lg-pill sm quiet" data-f aria-expanded={finer} onclick={() => (finer = !finer)}>{finer ? tr('Hide finer switches') : tr('Finer switches')}</button></div>
          {#if finer}
            <Row label="Calls and parties locked" kind="toggle" on={s.calls} onchange={(v) => apply({ calls: !!v })} />
            <Row label="New friends locked" kind="toggle" on={s.friends} onchange={(v) => apply({ friends: !!v })} />
            <Row label="Groups locked" kind="toggle" on={s.groups} onchange={(v) => apply({ groups: !!v })} />
          {/if}
          {#if s.reports.length}
            <p class="head">{tr('Reports sent to you')}</p>
            {#each s.reports as r (r.id)}
              <div class="rep">
                <b><span data-raw>@{r.username}</span> · {tr(REASON[r.reason] ?? 'Something else')}</b>
                <small>{stamp(r.at)}</small>
                {#if r.note}<p data-raw>{r.note}</p>{/if}
                {#each r.messages as msg}<blockquote data-raw>{msg.text}</blockquote>{/each}
              </div>
            {/each}
          {/if}
          <div class="row">
            {#if sure}
              <button class="lg-pill sm" data-f disabled={busy} onclick={stop}>{tr('Yes, stop managing')}</button>
              <button class="lg-pill sm quiet" data-f data-stay onclick={() => ask(false)}>{tr('Cancel')}</button>
            {:else}<button class="lg-pill sm quiet" data-f data-stop onclick={() => ask(true)}>{tr('Stop managing')}</button>{/if}
          </div>
        {/if}
      </div>
    {/if}
  {/each}
  {#if error}<p class="err" role="alert">{error}</p>{/if}
{/if}

<style>
  .mo { display: flex; flex-direction: column; gap: 12px; padding: 22px 24px; border-radius: 26px; text-align: left; flex: none; }
  p { margin: 0; color: var(--dim); font-size: 1.0625rem; line-height: 1.45; }
  .acct, .head { color: inherit; font-weight: 640; }
  .sub { font-size: 0.9375rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--dim); margin: 40px 6px 14px; }
  .switch { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .side { display: flex; align-items: center; justify-content: center; gap: 12px; min-height: 84px; border-radius: 24px; border: 2px solid rgba(255, 255, 255, 0.12); background: rgba(255, 255, 255, 0.05); color: var(--dim); font: inherit; font-size: 1.3125rem; font-weight: 700; cursor: pointer; }
  .side.on { background: rgba(110, 231, 160, 0.18); border-color: #6ee7a0; color: #fff; }
  .side.lock.on { background: rgba(255, 140, 120, 0.2); border-color: #ff9d8c; }
  .side:focus-visible { outline: 3px solid #fff; outline-offset: 3px; }
  .row { display: flex; flex-wrap: wrap; gap: 10px; }
  .rep { display: flex; flex-direction: column; gap: 4px; }
  .rep small { color: var(--faint); }
  blockquote { margin: 0; padding-left: 12px; border-left: 2px solid rgba(255, 255, 255, 0.2); overflow-wrap: anywhere; }
  .err { color: #ffc2b8; }
</style>
