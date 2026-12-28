<script lang="ts">
  // Under a linked account: whether parents manage it, and the info page in plain words. Shown once per version
  // of the text after signing in, and always reachable.
  import { tick } from 'svelte'
  import { tr, tf, locale } from './lang.svelte'
  import * as m from './manage.svelte'
  import { serverGet } from './online.svelte'
  import { api } from './api'
  import { toast } from './state.svelte'

  let mine = $state<m.Mine | null>(null)
  let show = $state(false)
  $effect(() => { m.mine().then(r => { mine = r; if (r.infoSeen < m.INFO_VERSION) show = true }).catch(() => {}) })

  // the button and the card take each other's place: the focus goes to the one that appears
  const focus = async (sel: string) => { await tick(); document.querySelector<HTMLElement>(sel)?.focus() }
  function open() { show = true; focus('.st .info button') }
  function close() {
    show = false
    focus('.st .more')
    if (mine && mine.infoSeen < m.INFO_VERSION) { mine.infoSeen = m.INFO_VERSION; m.infoSeen().catch(() => {}) }
  }
  let site = $state('')
  serverGet().then(s => (site = s.url)).catch(() => {})
  const report = () => api.openUrl(site).catch(() => toast(tr('This link cannot be opened')))
  const stamp = (at: number) => new Date(at).toLocaleString(locale(), { weekday: 'short', hour: '2-digit', minute: '2-digit' })
</script>

{#if mine?.locked}
  <div class="lk" role="status">
    <b>{tr('Locked right now, talk to your parents')}</b>
    <span>{mine.opensAt ? tf('Opens again {0}.', stamp(mine.opensAt)) : tr('Your parents open it again.')}</span>
  </div>
{/if}
{#if mine?.managed}<p class="mg">{tr('Your parents manage your account. They can lock and unlock chats, calls and parties on all your devices.')}</p>{/if}

{#if show}
  <div class="info">
    <b>{tr('Good to know')}</b>
    {#if mine?.managed}
      <p>{tr('Your parents can lock and unlock chats, calls and parties, and separately calls, new friends and groups. Through this they see your name, whether it is locked, and reports you send to them.')}</p>
      <p>{tr('They do not see messages or your friend list through this. But anyone who uses your signed-in profile or device can read what is on it.')}</p>
    {/if}
    <p>{tr('This server belongs to the person whose invitation you got. It stores your names and picture, how you sign in, your devices, friends and groups. It can read these.')}</p>
    <p>{tr('Messages are stored only encrypted. The server cannot read them or listen to calls, but it sees who writes to whom and when.')}</p>
    <p>{tr('If something is wrong: block and report the person on the website, and talk to an adult you trust. Germany: Nummer gegen Kummer 116 111, Monday to Saturday 2 to 8 pm. In an emergency: 110 or 112.')}</p>
    <p>{tr('Change or delete your account on the website, in the profile and settings.')}</p>
    <div class="acts">
      <button class="lg-pill sm pri" data-f data-default onclick={close}>{tr('Got it')}</button>
      {#if site}<button class="lg-pill sm" data-f onclick={report}>{tr('Report or block on the website')}</button>{/if}
    </div>
  </div>
{:else if mine}
  <button class="lg-pill sm quiet more" data-f onclick={open}>{tr('Help and privacy in plain words')}</button>
{/if}

<style>
  .lk, .info { display: flex; flex-direction: column; gap: 8px; padding: 16px 18px; border-radius: 20px; background: rgba(255, 255, 255, 0.07); }
  .lk { border: 1px solid #ff9d8c; }
  p { margin: 0; color: var(--dim); font-size: 1.0625rem; line-height: 1.45; }
  .mg { color: inherit; font-weight: 600; }
  .info button, .more { align-self: flex-start; }
  .acts { display: flex; flex-wrap: wrap; gap: 8px; }
</style>
