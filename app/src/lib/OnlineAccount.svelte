<script lang="ts">
  // "Sign in with account": used in Settings, Accounts and as a step of the setup guide. Optional everywhere.
  import Icon from './Icon.svelte'
  import { closeOv, hasOv, profile } from './state.svelte'
  import { on, refresh, startLink, cancelLink, unlink, approveLink, allowChat, openFriends, setSharing, serverGet, serverCheck, serverSet, serverErrors } from './online.svelte'
  import TextCaret from './TextCaret.svelte'
  import OnlineCare from './OnlineCare.svelte'
  import { lite, offerLite } from './litelogin.svelte'
  import Keys from './Keys.svelte'
  import { tr, tf, raw } from './lang.svelte'
  import { onDestroy } from 'svelte'
  let { setup = false }: { setup?: boolean } = $props()

  let sure = $state(false)
  $effect(() => { refresh() })

  let server = $state({ url: '', name: '', restricted: false })
  let editing = $state(false)
  let address = $state('')
  let found = $state<{ url: string; name: string } | null>(null)
  let note = $state('')
  let busy = $state(false)
  let removing = $state(false)
  const load = () => serverGet().then(s => (server = s)).catch(() => {})
  $effect(() => { load() })
  function edit() { address = server.url || 'https://'; found = null; note = ''; editing = true }
  async function check() {
    note = ''; found = null; busy = true
    try { found = await serverCheck(address) } catch (e) { note = tr(serverErrors[String(e)] ?? String(e)) }
    busy = false
  }
  async function use(url: string) {
    busy = true
    if (await serverSet(url)) { editing = false; removing = false; found = null; await load() }
    busy = false
  }
  // a changed address has to be checked again
  $effect(() => { if (found && address.trim().replace(/\/$/, '').toLowerCase() !== found.url.toLowerCase()) found = null })
  onDestroy(cancelLink)
  const v = $derived(on.v)
  const clock = $derived(`${Math.floor(on.left / 60)}:${String(on.left % 60).padStart(2, '0')}`)
  function friends() { if (hasOv('settings')) closeOv('settings'); openFriends() }
  const STATE: Record<string, string> = {
    waiting: 'Waiting for approval. The owner of the server has to let this account in.',
    declined: 'This account was not approved.',
    blocked: 'This account is blocked.',
    signedout: 'This PC is no longer signed in. Link the account again.',
  }
</script>

<div class="oa lg-inset quiet">
  <div class="head">
    <span class="ic"><Icon name="users" size={26} /></span>
    <span class="tx">
      <b>Obsydyn Online</b>
      <small>Friends, who is online and encrypted chat. Optional: without it Obsydyn works as before and contacts no server of ours.</small>
    </span>
  </div>

  {#if editing}
    <p class="note">{tr('The address of your own or a friend’s Obsydyn Online site.')}</p>
    <div class="field lg-field"><TextCaret value={address} placeholder="https://" /></div>
    <Keys bind:value={address} onenter={check} max={200} />
    {#if found}<p class="note">{tf('Found: {0} at {1}', raw(found.name), raw(found.url))}</p>{/if}
    {#if note}<p class="err" role="alert">{note}</p>{/if}
    {#if v?.linked}<p class="note">{tr('Changing or removing the server signs out and unlinks this PC first.')}</p>{/if}
    <div class="row">
      {#if found}<button class="lg-pill sm pri" data-f data-default disabled={busy} onclick={() => use(found!.url)}>{tr('Use this server')}</button>
      {:else}<button class="lg-pill sm pri" data-f disabled={busy} onclick={check}>{busy ? tr('Checking…') : tr('Check address')}</button>{/if}
      <button class="lg-pill sm quiet" data-f onclick={() => (editing = false)}>{tr('Cancel')}</button>
    </div>
  {:else}
    {#if server.url}<p class="note">{tf('Server: {0}', raw(server.name || server.url))} · <span data-raw>{server.url}</span></p>
    {:else if v && !v.available}<p class="note">{tr('No server address yet. Obsydyn contacts nothing until you type one.')}</p>{/if}
    <div class="row">
      <button class="lg-pill sm" class:pri={!server.url} data-f onclick={edit}>{server.url ? tr('Change server') : tr('Enter server address')}</button>
      {#if server.url}
        {#if removing}
          <button class="lg-pill sm" data-f disabled={busy} onclick={() => use('')}>{tr('Yes, remove and unlink')}</button>
          <button class="lg-pill sm quiet" data-f onclick={() => (removing = false)}>{tr('Cancel')}</button>
        {:else}<button class="lg-pill sm quiet" data-f onclick={() => (removing = true)}>{tr('Remove server')}</button>{/if}
      {/if}
    </div>
  {/if}
  {#if editing || !v || !v.available}
    {#if !v}<p class="note">Checking…</p>{/if}
  {:else if on.offer}
    <div class="link">
      <div class="qr" aria-label="QR code">{@html on.offer.qr}</div>
      <div class="steps">
        <p class="note">Scan the code with your phone, or open this page and type the code:</p>
        <p class="url" data-raw>{on.offer.verifyUrl}</p>
        <p class="code" data-raw>{on.offer.userCode}</p>
        <p class="note">The website must show the same check number:</p>
        <p class="check" data-raw>{on.offer.shortCheck}</p>
        <p class="wait"><i></i>{tf('Waiting for your confirmation. The code is valid for {0}.', clock)}</p>
      </div>
    </div>
    <div class="row"><button class="lg-pill sm" data-f onclick={cancelLink}>Cancel</button></div>
  {:else if !v.linked}
    {#if on.result}<p class="note">{on.result === 'declined' ? 'The website declined this PC.' : 'The code has expired.'}</p>{/if}
    <p class="note">{tf('Each profile links its own account. This one is for {0}.', raw(profile()?.name ?? ''))}</p>
    {#if v.restricted}<p class="note">A parent has to agree with their PIN.</p>{/if}
    <div class="row"><button class="lg-pill sm pri" data-f disabled={on.busy} onclick={startLink}><Icon name="key" size={20} />{on.result ? 'New code' : 'Sign in with account'}</button>
      <button class="lg-pill sm quiet" data-f onclick={() => offerLite()}>Use the account from Obsydyn Lite</button></div>
    {#if lite.note && !hasOv('litelogin')}<p class="note" role="status">{lite.note}</p>{/if}
  {:else}
    {#if v.restricted && !v.approved}
      <p class="note">An account is linked, but a parent has not allowed it for this profile.</p>
      <div class="row"><button class="lg-pill sm pri" data-f onclick={approveLink}>A parent allows it</button></div>
    {:else}
      <p class="who">
        <i class:on={v.connected}></i>
        {#if v.me}<b data-raw>{v.me.name}</b><small data-raw>@{v.me.username}</small>{:else}<b>Account linked</b>{/if}
      </p>
      {#if STATE[v.account]}<p class="note">{STATE[v.account]}</p>
      {:else if !v.connected}<p class="note">Not connected right now. Obsydyn keeps trying.</p>{/if}
      {#if v.shortCheck}<p class="note small">{tf('Check number of this PC: {0}', v.shortCheck)}</p>{/if}
      <OnlineCare />
    {/if}
    {#if v.approved && !setup}
      <div class="share">
        <button class="lg-pill sm" class:pri={v.pcShow} data-f role="switch" aria-checked={!!v.pcShow} onclick={() => setSharing(!v.pcShow, !v.pcShow && !!v.pcStart, !!v.trophies)}>{tr('Show my library online')}: {v.pcShow ? tr('On') : tr('Off')}</button>
        <button class="lg-pill sm" class:pri={v.pcStart} data-f role="switch" aria-checked={!!v.pcStart} disabled={!v.pcShow} onclick={() => setSharing(true, !v.pcStart, !!v.trophies)}>{tr('Allow starting games from the website')}: {v.pcStart ? tr('On') : tr('Off')}</button>
        <button class="lg-pill sm" class:pri={v.trophies} data-f role="switch" aria-checked={!!v.trophies} onclick={() => setSharing(!!v.pcShow, !!v.pcStart, !v.trophies)}>{tr('Who sees my achievements')}: {v.trophies ? tr('Friends') : tr('Nobody')}</button>
      </div>
      <p class="note small">{tr('Both are sealed for your own devices or your friends. The server cannot read them.')}</p>
      {#if v.pcShow}<p class="note small">{tr('Your Obsydyn Wrapped is on the website too. Hidden and locked games stay out.')}</p>{/if}
    {/if}
    <div class="row">
      {#if v.approved && !setup}<button class="lg-pill sm" data-f onclick={friends}><Icon name="users" size={20} />Friends{#if v.unread}<em>{v.unread}</em>{/if}</button>{/if}
      {#if v.restricted && v.approved}<button class="lg-pill sm" data-f role="switch" aria-checked={v.chat} onclick={() => allowChat(!v.chat)}>{v.chat ? 'Turn chat off' : 'Turn chat on'}</button>{/if}
      {#if sure}
        <button class="lg-pill sm" data-f onclick={() => { sure = false; unlink() }}>Yes, unlink</button>
        <button class="lg-pill sm quiet" data-f onclick={() => (sure = false)}>Cancel</button>
      {:else}
        <button class="lg-pill sm quiet" data-f disabled={on.busy} onclick={() => (sure = true)}>Unlink</button>
      {/if}
    </div>
  {/if}
  {#if on.error}<p class="err" role="alert">{on.error}</p>{/if}
</div>

<style>
  .oa { display: flex; flex-direction: column; gap: 14px; padding: 24px 26px; border-radius: 26px; text-align: left; margin-bottom: 12px; flex: none; }
  .field { min-height: 60px; border-radius: 30px; padding: 0 24px; font-size: 1.25rem; overflow-wrap: anywhere; word-break: break-all; }
  .head { display: flex; align-items: center; gap: 18px; }
  .ic { width: 54px; height: 54px; flex: none; border-radius: 18px; display: grid; place-items: center; background: rgba(255, 255, 255, 0.08); }
  .tx { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
  .tx b { font-size: 1.3125rem; }
  .tx small, .note { color: var(--dim); font-size: 1.0625rem; line-height: 1.45; margin: 0; }
  .small { font-size: 0.9375rem; color: var(--faint); }
  .share { display: flex; flex-wrap: wrap; gap: 10px; }
  .row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
  em { font-style: normal; min-width: 26px; height: 26px; padding: 0 7px; border-radius: 13px; display: inline-grid; place-items: center; background: var(--ac); color: #0a0c12; font-size: 0.875rem; font-weight: 700; margin-left: 8px; }
  .link { display: flex; gap: 30px; align-items: center; flex-wrap: wrap; }
  .qr { width: 232px; height: 232px; flex: none; border-radius: 18px; overflow: hidden; background: #fff; }
  .qr :global(svg) { width: 100%; height: 100%; display: block; }
  .steps { flex: 1 1 300px; display: flex; flex-direction: column; gap: 6px; min-width: 0; }
  .steps p { margin: 0; }
  .url { font-size: 1rem; overflow-wrap: anywhere; }
  .code { font-size: 2.5rem; font-weight: 700; letter-spacing: 0.1em; font-variant-numeric: tabular-nums; }
  .check { font-size: 1.5rem; font-weight: 640; letter-spacing: 0.08em; font-variant-numeric: tabular-nums; }
  .wait { display: flex; align-items: center; gap: 10px; color: var(--dim); font-size: 1rem; padding-top: 6px; }
  .wait i, .who i { width: 10px; height: 10px; flex: none; border-radius: 50%; background: var(--ac); }
  .wait i { animation: breathe 2.4s ease-in-out infinite; }
  .who { display: flex; align-items: center; gap: 12px; margin: 0; font-size: 1.1875rem; }
  .who i { background: rgba(255, 255, 255, 0.3); }
  .who i.on { background: #6ee7a0; }
  .who small { color: var(--faint); }
  .err { margin: 0; color: #ffc2b8; font-size: 1.0625rem; }
  @keyframes breathe { 50% { opacity: 0.3; } }
  @media (prefers-reduced-motion: reduce) { .wait i { animation: none; } }
</style>
