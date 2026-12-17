<script lang="ts">
  // The PC part of the guide: which OS account is the family account, whether it signs in by
  // itself, and what it opens into. The change runs as one administrator step; the system asks
  // for the password in its own window.
  import Icon from './Icon.svelte'
  import Row from './Row.svelte'
  import { api, type SysInfo } from './api'
  import { pairs } from './Opt'
  import { toast } from './state.svelte'
  import { tr, tf, raw } from './lang.svelte'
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
  // Bazzite names the Steam session gamescope-session-ogui-steam, other builds gamescope-session-steam
  const steamId = $derived(sys?.sessions.find(([id]) => /^gamescope-session.*steam/.test(id))?.[0] ?? null)
  const hasSteam = $derived(!!steamId)
  // only SDDM and Plasma Login Manager are changed; with another one (GDM) Obsydyn leaves the sign-in alone
  const fixedLogin = $derived(!win && !!sys?.login && sys.login !== 'sddm' && sys.login !== 'plasmalogin')
  const desktopSession = $derived(sys?.sessions.find(([id]) => /plasma|gnome|kde/i.test(id))?.[0] ?? null)
  const ACCTS = $derived(pairs([
    ...(sys?.users ?? []).map(u => [u, u === sys?.me ? tf('{0} (you)', raw(u)) : raw(u)] as [string, string]),
    ...(sys?.users.some(u => u.toLowerCase() === newName.toLowerCase()) ? [] : [['__new', tf('New account "{0}"', raw(newName))] as [string, string]]),
    ['', 'No family account'],
  ]))
  const HOW = $derived(pairs([
    ['console', 'Obsydyn only, like a console'],
    ['desktop', 'Desktop, with Obsydyn in front'],
    ...(hasSteam && !fixedLogin ? [['steam', 'Steam Gaming Mode'] as [string, string]] : []),

  ]))

  onMount(async () => {
    try { sys = await api.systemInfo() } catch { sys = null; return }
    const fam = sys.users.find(u => /family|familie/i.test(u))
    acct = sys.console_users[0] ?? fam ?? (sys.users.length > 1 ? '' : '__new')
    if (sys.os === 'windows') how = 'desktop'
    else if (sys.login && sys.login !== 'sddm' && sys.login !== 'plasmalogin') { how = 'desktop'; auto = false }
    else if (sys.session && /^gamescope-session.*steam/.test(sys.session) && sys.autologin === acct) how = 'steam'
  })

  const sysLine = $derived(!sys ? '' : [tf('signed in as {0}', raw(sys.me)), sys.autologin ? tf('signs in by itself to {0}', raw(sys.autologin)) : ''].filter(Boolean).join(' · '))
  // what happens, in short lines: when it starts, what opens, what stays as it is. Account names are never translated.
  const plan = $derived.by((): { icon: string; text: string }[] => {
    if (!sys) return []
    if (!acct) return [{ icon: 'user', text: sys.autologin ? tf('Obsydyn starts only for you. The PC still signs in to {0} by itself.', raw(sys.autologin)) : tr('Obsydyn starts only for you.') }]
    const mode = win || how === 'desktop' ? 'desktop' : how === 'console' ? 'console' : 'steam'
    const u = raw(user)
    const out = [
      { icon: 'power', text: auto ? tf('When the PC turns on it signs in to {0} by itself.', u) : tf('When someone signs in to {0}.', u) },
      mode === 'desktop' ? { icon: 'monitor', text: tr('Obsydyn opens full screen over the desktop.') }
        : mode === 'console' ? { icon: 'tv', text: tr('Obsydyn opens alone, like a console. Switch to desktop is in the power menu.') }
        : { icon: 'pad', text: tr('Steam Gaming Mode opens.') },
    ]
    if (user !== sys.me) out.push({ icon: 'user', text: tf('Your own account {0} stays a normal desktop.', raw(sys.me)) })
    return out
  })

  async function apply() {
    if (!sys || busy) return
    busy = true; msg = ''; ok = false; needPw = false
    try {
      if (!acct) { await api.setupPc(null, 'off', false, null); msg = tr('Done. Obsydyn starts only for you.') }
      else {
        if (acct === '__new') { msg = tf('Creating {0}...', raw(newName)); await api.createOsUser(newName) }
        await api.setupPc(user, win ? 'desktop' : how, auto && !fixedLogin, desktopSession)
        msg = tf('Done. {0} is the family account.', raw(user))
        if (acct === '__new') { sys = await api.systemInfo(); acct = newName }
      }
      ok = true; toast(tr('PC set up'))
    } catch (e) {
      const m = String(e)
      if (m === 'cancelled') msg = tr('Cancelled. Nothing was changed.')
      else if (m.startsWith('login:')) msg = tf('This PC signs in with {0}, which Obsydyn does not change. Choose Desktop with automatic sign-in off, or set automatic sign-in in the system settings.', raw(m.slice(6).toUpperCase()))
      else if (m === 'password') { needPw = true; msg = tf('{0} has a password, so Windows has to keep it itself. Obsydyn already starts for {0}.', raw(user)) }
      else msg = tr('The system did not allow the change: ') + m
    }
    busy = false
  }
</script>

{#if !sys}
  <div class="muted">{tr('Looking at this PC...')}</div>
{:else}
  <div class="sys lg-inset quiet"><Icon name="monitor" size={26} /><span data-raw><b>{sys.distro}</b> · {sysLine}</span></div>
  <div class="rows">
    <Row label="Family account" desc="The account the TV and everyone else use" kind="cycle" value={acct} options={ACCTS} onchange={(v) => (acct = String(v))} />
    {#if acct}
      {#if !win && !fixedLogin}<Row label="Opens into" kind="cycle" value={how} options={HOW} onchange={(v) => (how = String(v))} />{/if}
      {#if !fixedLogin}<Row label="Sign in automatically" desc={win ? 'Works for accounts without a password' : 'No login screen when the PC starts'} kind="toggle" on={auto} onchange={(v) => (auto = !!v)} />{/if}
    {/if}
  </div>
  {#if fixedLogin}<p class="small muted">{tf('This PC signs in with {0}. Obsydyn leaves automatic sign-in to the system settings and only starts with the account.', raw((sys.login ?? "").toUpperCase()))}</p>{/if}
  <div class="happens lg-inset quiet" data-raw>
    <div class="ph">{tr('What happens')}</div>
    {#each plan as l}<div class="pl"><Icon name={l.icon} size={22} /><span>{l.text}</span></div>{/each}
  </div>
  <div class="acts">
    <button class="lg-pill lg-float pri" data-f onclick={apply} disabled={busy}><Icon name={ok ? 'check' : 'shield'} size={22} />{busy ? tr('Setting up...') : ok ? tr('Set up again') : tr('Set up this PC')}</button>
    {#if needPw}<button class="lg-pill lg-float" data-f onclick={() => api.openOs('netplwiz')}><Icon name="key" size={22} />Open Windows sign-in</button>{/if}
  </div>
  {#if msg}<p class="msg" class:ok>{msg}</p>{/if}
  {#if needPw}<p class="small muted">In the window, pick {raw(user)}, untick "Users must enter a user name and password", press OK and type the password there. If the tick box is missing, turn off "Only allow Windows Hello sign-in" in Sign-in options.</p>{/if}
  {#if !msg}<p class="small muted">{win ? 'Windows asks for permission once.' : 'The system asks for your password once.'} You can change this later in Settings, Startup.</p>{/if}
{/if}

<style>
  .sys { display: flex; align-items: center; gap: 14px; padding: 14px 22px; border-radius: 28px; font-size: 1.0625rem; color: var(--dim); }
  .sys b { color: var(--ink); font-weight: 650; }
  .rows { display: flex; flex-direction: column; gap: 10px; }
  .happens { display: flex; flex-direction: column; gap: 12px; padding: 18px 24px; border-radius: 28px; }
  .ph { font-size: 0.8125rem; letter-spacing: 0.08em; text-transform: uppercase; color: var(--dim); }
  .pl { display: flex; align-items: flex-start; gap: 14px; font-size: 1.0625rem; line-height: 1.45; color: var(--ink); text-wrap: pretty; }
  .pl :global(svg) { flex: none; margin-top: 2px; color: var(--dim); }
  .acts { display: flex; gap: 14px; }
  .msg { margin: 0; font-size: 1.0625rem; color: #ffb86b; }
  .msg.ok { color: #7ee2a8; }
  .small { font-size: 0.9375rem; margin: 0; line-height: 1.5; text-wrap: pretty; }
  .msg { text-wrap: pretty; }
</style>
