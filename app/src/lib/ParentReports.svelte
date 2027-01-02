<script lang="ts">
  // Settings, Profiles: a child's play time on the parents' page of the website. Linked with a code behind the
  // parent PIN. The child's own profile always shows that it is on.
  import { onDestroy, tick } from 'svelte'
  import Row from './Row.svelte'
  import { tr, tf, raw, locale } from './lang.svelte'
  import { askParent } from './parent.svelte'
  import { errorText } from './online.svelte'
  import { toast } from './state.svelte'
  import * as r from './kidreports.svelte'

  let list = $state<r.Kid[]>([])
  let mine = $state(false)
  let cur = $state<{ kid: r.Kid; pin: string; offer: r.Offer | null; done: boolean } | null>(null)
  let sure = $state(false)
  let error = $state('')
  let timer = 0
  const load = () => r.kids().then(l => (list = l)).catch(() => {})
  load()
  r.mine().then(v => (mine = v)).catch(() => {})
  onDestroy(() => clearTimeout(timer))

  const desc = (k: r.Kid) => !k.on ? 'Parents see play time and program time of this profile on the Obsydyn website. No chats, no pictures.'
    : k.at ? tf('On. Last sent: {0}', new Date(k.at * 1000).toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'short' })) : 'On. The first report is sent in a moment.'

  function close() { clearTimeout(timer); cur = null; sure = false; error = '' }
  async function press(k: r.Kid) {
    if (cur?.kid.profile === k.profile) return close()
    close()
    const pin = await askParent('Parent PIN', k.profile)
    if (pin === null) return
    cur = { kid: k, pin, offer: null, done: false }
    if (!k.on) await start()
  }
  async function start() {
    if (!cur) return
    error = ''
    try { cur.offer = await r.link(cur.kid.profile, cur.pin); wait() } catch (e) { error = errorText(e) }
  }
  function wait() {
    const mineNow = cur
    timer = window.setTimeout(async () => {
      if (!cur || cur !== mineNow) return
      try {
        const s = await r.poll(cur.kid.profile, cur.pin)
        if (cur !== mineNow) return
        if (s === 'linked') { cur.done = true; load(); return }
        if (s === 'expired') { cur.offer = null; error = tr('The code has expired.'); return }
      } catch { /* offline for a moment: asked again */ }
      wait()
    }, 3000)
  }
  async function ask(v: boolean) { sure = v; await tick(); document.querySelector<HTMLElement>(v ? '.rep [data-stay]' : '.rep [data-stop]')?.focus() }
  async function stop() {
    if (!cur) return
    try { await r.end(cur.kid.profile, cur.pin); close(); load(); toast(tr('Reports are off')) } catch (e) { error = errorText(e) }
  }
</script>

{#if mine}<Row label="Your parents see your play time" desc="Play time and program time of this profile are on your parents' page on the Obsydyn website. Chats and pictures are not." kind="info" value="On" />{/if}
{#if list.length}
  <div class="sub">{tr('Play time for parents')}</div>
  {#each list as k (k.profile)}
    <Row label={raw(k.name)} desc={desc(k)} kind="button" value={cur?.kid.profile === k.profile ? 'Close' : k.on ? 'Manage' : 'Switch on'} onclick={() => press(k)} />
    {#if cur?.kid.profile === k.profile}
      <div class="rep lg-inset quiet">
        {#if cur.done && cur.offer}
          <p>{tr('Linked. Does the website show the same number?')}</p>
          <p class="num">{cur.offer.check}</p>
          <p>{tr('If not, end it here and on the website, and link again.')}</p>
          <div class="row"><button class="lg-pill sm pri" data-f data-default onclick={close}>{tr('Yes, it is the same')}</button><button class="lg-pill sm" data-f onclick={stop}>{tr('No, end it')}</button></div>
        {:else if k.on}
          <p>{tr('The reports are sealed on this PC. Only the parents can read them, not the server.')}</p>
          {#if sure}
            <p>{tr('No more reports are sent. What is already on the website stays until you remove the child there.')}</p>
            <div class="row"><button class="lg-pill sm" data-f data-stay onclick={() => ask(false)}>{tr('Keep it on')}</button><button class="lg-pill sm warn" data-f onclick={stop}>{tr('Turn off')}</button></div>
          {:else}
            <div class="row"><button class="lg-pill sm" data-f data-stop onclick={() => ask(true)}>{tr('Turn off')}</button></div>
          {/if}
        {:else if cur.offer}
          <p>{tr('On the Obsydyn website, open your profile, then Family, then add a child, and type in this code:')}</p>
          <p class="code">{cur?.offer?.code}</p>
          <p>{tr('The code works for 10 minutes. Waiting for the website …')}</p>
        {:else if error}
          <div class="row"><button class="lg-pill sm pri" data-f data-default onclick={start}>{tr('New code')}</button></div>
        {:else}<p>{tr('One moment …')}</p>{/if}
        {#if error}<p class="err" role="alert">{error}</p>{/if}
      </div>
    {/if}
  {/each}
{/if}

<style>
  .sub { font-size: 0.9375rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--dim); margin: 40px 6px 14px; }
  .rep { display: flex; flex-direction: column; gap: 12px; padding: 22px 24px; border-radius: 26px; text-align: left; flex: none; }
  .rep p { margin: 0; line-height: 1.45; }
  .code { font-size: 34px; font-weight: 650; letter-spacing: .12em; font-variant-numeric: tabular-nums; color: var(--text, #fff); }
  .num { font-size: 22px; font-weight: 600; letter-spacing: .04em; font-variant-numeric: tabular-nums; color: var(--text, #fff); }
  .row { display: flex; gap: 10px; flex-wrap: wrap; }
  .err { color: var(--warn, #ffb4a8); }
</style>
