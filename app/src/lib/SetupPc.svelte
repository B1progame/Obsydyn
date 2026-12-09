<script lang="ts">
  // The PC part of the guide: which OS account is the family account, whether it signs in by
  // itself, and what it opens into. The change runs as one administrator step; the system asks
  // for the password in its own window.
  import Icon from './Icon.svelte'
  import Row from './Row.svelte'
  import { api, type SysInfo } from './api'
  import { pairs } from './Opt'
  import { toast } from './state.svelte'
  import { onMount } from 'svelte'

  let sys = $state<SysInfo | null>(null)
  let acct = $state('__new')
  let how = $state('console')
  let auto = $state(true)
  let busy = $state(false)
  let msg = $state('')
  let ok = $state(false)
  let needPw = $state(false)

  const win = $derived(sys?.os === 'windows')
  const newName = $derived(win ? 'Family' : 'family')
  const user = $derived(acct === '__new' ? newName : acct)
  const hasSteam = $derived(!!sys?.sessions.some(([id]) => id === 'gamescope-session-steam'))
  const desktopSession = $derived(sys?.sessions.find(([id]) => /plasma|gnome|kde/i.test(id))?.[0] ?? null)
  const ACCTS = $derived(pairs([
    ...(sys?.users ?? []).map(u => [u, u === sys?.me ? `${u} (you)` : u] as [string, string]),
    ...(sys?.users.some(u => u.toLowerCase() === newName.toLowerCase()) ? [] : [['__new', `New account "${newName}"`] as [string, string]]),
    ['', 'No family account'],
  ]))
  const HOW = $derived(pairs([
    ['console', 'Obsydyn only, like a console'],
    ['desktop', 'Desktop, with Obsydyn in front'],
    ...(hasSteam ? [['steam', 'Steam Gaming Mode'] as [string, string]] : []),
  ]))

  onMount(async () => {
    try { sys = await api.systemInfo() } catch { sys = null; return }
    const fam = sys.users.find(u => /family|familie/i.test(u))
    acct = sys.console_users[0] ?? fam ?? (sys.users.length > 1 ? '' : '__new')
    if (sys.os === 'windows') how = 'desktop'
    else if (sys.session === 'gamescope-session-steam' && sys.autologin === acct) how = 'steam'
  })

  const summary = $derived.by(() => {
    if (!sys) return ''
    if (!acct) return `Obsydyn starts only for you. ${sys.autologin ? `The PC still signs in to ${sys.autologin} by itself.` : ''}`
    const me = user === sys.me
    const start = auto ? `When the PC turns on it signs in to ${user} by itself` : `When someone signs in to ${user}`
    const into = win || how === 'desktop' ? 'and opens Obsydyn full screen over the desktop.' : how === 'console' ? 'and opens Obsydyn alone, like a console. Switch to desktop is in the power menu.' : 'and opens Steam Gaming Mode.'
    return `${start} ${into}${me ? '' : ` Your own account ${sys.me} stays a normal desktop.`}`
  })

  async function apply() {
    if (!sys || busy) return
    busy = true; msg = ''; ok = false; needPw = false
    try {
      if (!acct) { await api.setupPc(null, 'off', false, null); msg = 'Done. Obsydyn starts only for you.' }
      else {
        if (acct === '__new') { msg = `Creating ${newName}...`; await api.createOsUser(newName) }
        await api.setupPc(user, win ? 'desktop' : how, auto, desktopSession)
        msg = `Done. ${user} is the family account.`
        if (acct === '__new') { sys = await api.systemInfo(); acct = newName }
      }
      ok = true; toast('PC set up')
    } catch (e) {
      const m = String(e)
      if (m === 'cancelled') msg = 'Cancelled. Nothing was changed.'
      else if (m === 'password') { needPw = true; msg = `${user} has a password, so Windows has to keep it itself. Obsydyn already starts for ${user}.` }
      else msg = 'The system did not allow the change: ' + m
    }
    busy = false
  }
</script>

{#if !sys}
  <div class="muted">Looking at this PC...</div>
{:else}
  <div class="sys"><Icon name="monitor" size={26} /><span><b>{sys.distro}</b> · signed in as {sys.me}{#if sys.autologin} · signs in by itself to {sys.autologin}{/if}</span></div>
  <div class="rows">
    <Row label="Family account" desc="The account the TV and everyone else use" kind="cycle" value={acct} options={ACCTS} onchange={(v) => (acct = String(v))} />
    {#if acct}
      {#if !win}<Row label="Opens into" kind="cycle" value={how} options={HOW} onchange={(v) => (how = String(v))} />{/if}
      <Row label="Sign in automatically" desc={win ? 'Works for accounts without a password' : 'No login screen when the PC starts'} kind="toggle" on={auto} onchange={(v) => (auto = !!v)} />
    {/if}
  </div>
  <p class="sum">{summary}</p>
  <div class="acts">
    <button class="btn primary" data-f onclick={apply} disabled={busy}><Icon name={ok ? 'check' : 'shield'} size={22} />{busy ? 'Setting up...' : ok ? 'Set up again' : 'Set up this PC'}</button>
    {#if needPw}<button class="btn" data-f onclick={() => api.openOs('netplwiz')}><Icon name="key" size={22} />Open Windows sign-in</button>{/if}
  </div>
  {#if msg}<p class="msg" class:ok>{msg}</p>{/if}
  {#if needPw}<p class="small muted">In the window, pick {user}, untick "Users must enter a user name and password", press OK and type the password there. If the tick box is missing, turn off "Only allow Windows Hello sign-in" in Sign-in options.</p>{/if}
  {#if !msg}<p class="small muted">{win ? 'Windows asks for permission once.' : 'The system asks for your password once.'} You can change this later in Settings, Startup.</p>{/if}
{/if}

<style>
  .sys { display: flex; align-items: center; gap: 14px; padding: 14px 20px; border-radius: 22px; background: rgba(255, 255, 255, 0.06); font-size: 1.0625rem; color: var(--dim); }
  .sys b { color: var(--ink); font-weight: 650; }
  .rows { display: flex; flex-direction: column; gap: 10px; }
  .sum { font-size: 1.125rem; line-height: 1.5; color: var(--ink); margin: 0; }
  .acts { display: flex; gap: 14px; }
  .msg { margin: 0; font-size: 1.0625rem; color: #ffb86b; }
  .msg.ok { color: #7ee2a8; }
  .small { font-size: 0.9375rem; margin: 0; line-height: 1.5; }
</style>
