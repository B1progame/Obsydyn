<script lang="ts">
  import { callsWork, startCalls, refresh as refreshCalls } from './chat/calls.svelte'
  import { startCall } from './chat/act'
  // The friends page of the online account: the list with requests on the left, one encrypted chat on the right.
  import Icon from './Icon.svelte'
  import Invite from './Invite.svelte'
  import Keys from './Keys.svelte'
  import TextCaret from './TextCaret.svelte'
  import { closeOv, openOv } from './state.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { on, refresh, reload, openChat, send, safety, request, respond, removeFriend, openWeb, allowChat, mute, block } from './online.svelte'
  import { tr, tf, locale, raw } from './lang.svelte'
  import { tagOf, plain, tagged, answered } from './rounds'
  import { addRound, roundGame } from './rounds.svelte'
  import { playGame } from './state.svelte'
  import { onMount, tick } from 'svelte'

  import Bubble from './chat/Bubble.svelte'
  import MessageMenu from './chat/MessageMenu.svelte'
  import AttachSheet from './chat/AttachSheet.svelte'
  import Viewer from './chat/Viewer.svelte'
  import ChatIcon from './chat/ChatIcon.svelte'
  import TrustLine from './chat/TrustLine.svelte'
  import TransferCard from './chat/TransferCard.svelte'
  import { trust, mark } from './chat/trust.svelte'
  import ScreenEffect from './chat/web/effects/ScreenEffect.svelte'
  import FxPicker from './chat/FxPicker.svelte'
  import { type ScreenFx, type TextFx, type BubbleFx, type Fx } from './chat/web/effects/model'
  import { chat, show, hideAll, sendWithEffects, undoDelete, clearMedia } from './chat/engine.svelte'
  import type { Message } from './online.svelte'
  import { social, child, setTyping, sayTyping, loadPlans, clearChat, leaveGroup } from './chat/social.svelte'
  import NewGroup from './chat/NewGroup.svelte'
  import Report from './chat/Report.svelte'
  import GameNight from './chat/GameNight.svelte'

  const v = $derived(on.v)
  const friend = $derived(v?.friends.find(f => f.id === on.chat))
  const group = $derived(v?.groups?.find(g => g.id === on.chat))
  const who = (id?: string) => group?.members.find(m => m.id === id)?.name ?? ''
  let members = $state(false), inviting = $state(false), more = $state(false)
  const muted = $derived(friend?.muted ?? group?.muted ?? null)
  async function invite(text: string) { const ok = await send(text); if (ok) inviting = false; return ok }
  // an invitation can be answered until an hour after its time
  const open = (min: number) => min * 60000 > Date.now() - 3600000
  async function answer(text: string, min: number, yes: boolean) {
    const g = roundGame(text), name = g?.title ?? ''
    const reply = yes ? (name ? tf('I am in: {0}.', raw(name)) : tr('I am in.')) : (name ? tf('I cannot make it: {0}.', raw(name)) : tr('I cannot make it.'))
    if (await send(tagged(reply, yes ? 'y' : 'n', min * 60000)) && yes) addRound({ at: min * 60000, title: name || plain(text) })
  }
  function start(text: string) { const g = roundGame(text); if (g) { closeOv('friends'); playGame(g) } }
  let writing = $state(false), adding = $state(false), sure = $state(false)
  // the rarer things, each a sheet of its own; `back` steps out of its inner steps first
  let panel = $state<'' | 'group' | 'report' | 'nights'>(''), sub = $state<{ back: () => boolean }>()
  let reportWho = $state(''), reportWhat = $state(''), clearing = $state(false), leaving = $state(false)
  const nights = $derived(social.plans.filter(p => p.conv === on.chat && p.at > Date.now() - 3600_000))
  const night = (ms: number) => new Date(ms).toLocaleString(locale(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  function sheet(p: 'group' | 'report' | 'nights', who = '', what = '') { reportWho = who; reportWhat = what; on.error = ''; panel = p; setTimeout(() => focusFirst('.sub [data-f]'), 60) }
  function unsheet() { panel = ''; setTimeout(() => focusFirst(), 40) }
  let menu = $state(''), attach = $state<'' | 'stickers' | 'media' | 'game'>(''), viewing = $state(''), viewAt = $state(0), wiping = $state(false)
  // effects for the next message: on all of the text a movement and styles, one for the bubble, one for the screen
  let effects = $state(false), fxText = $state<TextFx[]>([]), fxBubble = $state<BubbleFx | ''>(''), fxScreen = $state<ScreenFx | ''>('')
  let playingFx = $state<{ fx: ScreenFx; text: string } | null>(null)
  const menuFor = $derived(on.messages.find(m => m.id === menu && !m.gone))
  const viewed = $derived(on.messages.find(m => m.id === viewing && !m.gone))
  const shown = $derived(on.messages.filter(m => !(chat.deleting && chat.deleting.conv === on.chat && chat.deleting.id === m.id)))
  const person = (id: string) => id === v?.me?.id ? tr('You') : group ? who(id) : friend?.name ?? ''
  function shut() { menu = ''; setTimeout(() => focusFirst('.log [data-f]:last-of-type'), 40) }
  const replay = (m: Message) => { if (m.fx?.s) playingFx = { fx: m.fx.s, text: m.text ?? '' } }
  let again = $state<Record<string, number>>({})
  const playAgain = (m: Message) => { again[m.id] = (again[m.id] ?? 0) + 1; replay(m) }
  // a screen effect plays once, when a message with one arrives in the open chat
  let openedAt = 0, played = ''
  $effect(() => {
    const last = on.messages[on.messages.length - 1]
    if (last && last.id !== played && last.fx?.s && last.at > openedAt - 5000) { played = last.id; replay(last) }
  })
  // files of what is on screen; the decrypted copies go when the chat is left
  $effect(() => { show(on.messages.slice()) })
  $effect(() => { on.chat; openedAt = Date.now(); playingFx = null; menu = ''; attach = ''; viewing = ''; return hideAll })

  let draft = $state(''), name = $state(''), sending = $state(false)
  let log = $state<HTMLElement>()

  onMount(() => { refresh().then(() => { if (on.v?.linked && on.v.approved) reload() }); setTimeout(() => focusFirst(), 60) })
  $effect(() => {
    backHandlers.friends = () => {
      if (viewing) viewing = ''
      else if (menu) shut()
      else if (panel) { if (!sub?.back()) unsheet() }
      else if (attach) attach = ''
      else if (effects) effects = false
      else if (writing) writing = false
      else if (adding) adding = false
      else if (on.chat) { on.chat = ''; setTimeout(() => focusFirst(), 40) }
      else closeOv('friends')
    }
    return () => { delete backHandlers.friends }
  })
  // the newest message stays in view
  $effect(() => { on.messages.length; tick().then(() => log?.scrollTo({ top: log.scrollHeight })) })
  $effect(() => { on.chat; sure = false; writing = false; members = false; inviting = false; more = false; clearing = false; leaving = false; if (on.chat) void loadPlans() })
  // "writing" is told while the words change, at most every three seconds
  $effect(() => { if (writing && draft && !effects) sayTyping(on.chat) })

  function write() { writing = true; setTimeout(() => focusFirst('.compose [data-f]'), 60) }
  function add() { name = ''; adding = true; setTimeout(() => focusFirst('.compose [data-f]'), 60) }
  async function submit() {
    if (sending) return
    sending = true
    const text = draft.trim()
    const fx: Fx = { ...(fxText.length && text ? { r: fxText.map(f => [0, text.length, f] as [number, number, TextFx]) } : {}), ...(fxBubble ? { b: fxBubble } : {}), ...(fxScreen ? { s: fxScreen } : {}) }
    const ok = Object.keys(fx).length && text ? await sendWithEffects(on.chat, text, fx) : await send(draft)
    if (ok) { draft = ''; writing = false; effects = false; fxText = []; fxBubble = ''; fxScreen = '' }
    sending = false
  }
  function ask() { const n = name; adding = false; request(n) }
  const time = (at: number) => new Date(at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
  const account = () => { closeOv('friends'); openOv('settings') }

  /** the press on this button is what opens the microphone */
  async function ring(id: string, video: boolean) {
    await startCalls()
    if (await refreshCalls()) await startCall(id, video)
  }
</script>

<div class="fr lg-scrim">
  <div class="panel lg" data-ov>
    <header>
      <span class="title">Friends</span>
      {#if v?.linked && v.approved}
        <span class="state"><i class:on={v.connected}></i>{v.connected ? tf('Online · {0} ms', v.latencyMs ?? 0) : 'Not connected'}</span>
      {/if}
      <span class="sp"></span>
      <button class="lg-pill sm" data-f onclick={() => closeOv('friends')}>Close</button>
    </header>

    {#if !v?.available}
      <p class="empty">{tr('No server address yet. Obsydyn contacts nothing until you type one.')}</p>
    {:else if !v.linked || !v.approved}
      <div class="empty">
        <p>This profile has no account linked.</p>
        <button class="lg-pill sm pri" data-f data-default onclick={account}>Open Settings, Accounts</button>
      </div>
    {:else if v.account && v.account !== 'approved'}
      <p class="empty">{v.account === 'blocked' ? 'This account is blocked.' : v.account === 'signedout' ? 'This PC is no longer signed in. Link the account again.' : v.account === 'declined' ? 'This account was not approved.' : 'The account is still waiting for approval.'}</p>
    {:else}
      <div class="cols">
        <div class="list" data-col="friends">
          <TrustLine />
          {#if v.chat}<TransferCard />{/if}
          <button class="lg-pill sm" data-f data-default onclick={add}><Icon name="plus" size={20} />Add a friend</button>
          {#each v.incoming as u (u.id)}
            <div class="req lg-inset quiet">
              <span class="tx"><b data-raw>{u.name}</b><small>wants to be your friend</small></span>
              <span class="btns">
                <button class="lg-pill sm" data-f onclick={() => respond(u.id, true)}>Accept</button>
                <button class="lg-pill sm quiet" data-f onclick={() => respond(u.id, false)}>Decline</button>
              </span>
            </div>
          {/each}
          {#each v.friends as f (f.id)}
            <button class="who lg-inset" class:sel={on.chat === f.id} data-f onclick={() => openChat(f.id)}>
              <span class="av" data-raw>{f.name.slice(0, 1).toUpperCase()}<i class:on={f.online}></i></span>
              <span class="tx"><b data-raw>{f.name}</b><small>{f.blocked ? tr('Blocked') : f.online ? 'Online' : 'Offline'}{f.muted != null ? ' · ' + tr('Muted') : ''}</small></span>
              {#if f.unread}<em>{f.unread}</em>{/if}
            </button>
          {:else}
            <p class="note">No friends yet. Add one with their account name.</p>
          {/each}
          {#if v.chat && v.groups?.length}
            <p class="note small">{tr('Groups')}</p>
            {#each v.groups as g (g.id)}
              <button class="who lg-inset" class:sel={on.chat === g.id} data-f onclick={() => openChat(g.id)}>
                <span class="av"><Icon name="users" size={20} /></span>
                <span class="tx"><b data-raw>{g.name}</b><small>{tf('{0} members', g.members.length)}{g.muted != null ? ' · ' + tr('Muted') : ''}</small></span>
                {#if g.unread}<em>{g.unread}</em>{/if}
              </button>
            {/each}
          {/if}
          {#each v.outgoing as u (u.id)}
            <div class="req lg-inset quiet"><span class="tx"><b data-raw>{u.name}</b><small>Request sent</small></span></div>
          {/each}
          {#if v.chat && !child()}<button class="lg-pill sm quiet" data-f onclick={() => sheet('group')}><Icon name="users" size={20} />{tr('New group')}</button>{/if}
        </div>

        <div class="chat lg-inset quiet" data-col="chat">
          {#if !friend && !group}
            <p class="empty">Choose a friend to chat.</p>
          {:else}
            <div class="bar">
              <b data-raw>{friend?.name ?? group?.name}</b>
              <span class="sp"></span>
              {#if group}
              <button class="lg-pill sm quiet" data-f aria-pressed={members} onclick={() => (members = !members)}><Icon name="users" size={19} />{tr('Members')}</button>
              {#if callsWork()}<button class="lg-pill sm quiet" data-f onclick={() => openOv('talk')}><Icon name="mic" size={19} />{tr('Party')}</button>
              {:else}<button class="lg-pill sm quiet" data-f onclick={() => openWeb('groups')} title={tr('Parties and calls happen in the browser')}><Icon name="globe" size={19} />{tr('Call')}</button>{/if}
              {:else if friend && !friend.blocked}
              {#if v.chat}<button class="lg-pill sm quiet" data-f onclick={safety}><Icon name="lock" size={19} />Safety number</button>{/if}
              {#if v.chat && callsWork()}
                <button class="lg-pill sm quiet" data-f onclick={() => ring(friend.id, false)}><Icon name="phone" size={19} />{tr('Call')}</button>
                <button class="lg-pill sm quiet" data-f onclick={() => ring(friend.id, true)}><Icon name="camera" size={19} />{tr('Video call')}</button>
              {:else}<button class="lg-pill sm quiet" data-f onclick={() => openWeb('call', friend.id)} title={tr('Calls happen in the browser')}><Icon name="globe" size={19} />{tr('Call')}</button>{/if}
              {#if sure}<button class="lg-pill sm" data-f onclick={() => removeFriend(friend.id)}>Yes, remove</button>
              {:else}<button class="lg-pill sm quiet" data-f onclick={() => (sure = true)}>Remove</button>{/if}
              {/if}
              <button class="lg-pill sm quiet" data-f aria-pressed={more} onclick={() => (more = !more)}>{tr('More')}</button>
            </div>
            {#if group && members}
              <div class="safety">{#each group.members as m (m.id)}<small data-raw>{m.name} @{m.username}</small>{/each}</div>
            {/if}
            {#if on.safety}
              <div class="safety">
                <p data-raw>{on.safety}</p>
                <small>Compare it with your friend, in person or on a call. The same number on both sides means nobody is in between.</small>
                {#if trust.people[on.chat]?.checked && !trust.people[on.chat]?.held}<small role="status">{tr('You have compared this number.')}</small>
                {:else if trust.people[on.chat]}<button class="lg-pill sm quiet" data-f onclick={() => mark(on.chat, 'compared')}>{tr('The numbers match')}</button>{/if}
              </div>
            {/if}
            {#if more}
              <div class="round">
                {#if muted != null}<button class="lg-pill sm" data-f onclick={() => mute(on.chat, null)}>{tr('Turn sound on')}</button>
                {:else}
                  <button class="lg-pill sm quiet" data-f onclick={() => mute(on.chat, 1)}>{tr('Mute for 1 hour')}</button>
                  <button class="lg-pill sm quiet" data-f onclick={() => mute(on.chat, 8)}>{tr('Mute for 8 hours')}</button>
                  <button class="lg-pill sm quiet" data-f onclick={() => mute(on.chat, 0)}>{tr('Mute until I turn it on')}</button>
                {/if}
                {#if friend}<button class="lg-pill sm quiet" data-f onclick={() => block(friend.id, !friend.blocked)}>{friend.blocked ? tr('Unblock') : tr('Block')}</button>{/if}
              </div>
              <div class="round">
                {#if v.chat && !friend?.blocked}<button class="lg-pill sm quiet" data-f onclick={() => sheet('nights')}>{tr('Game night')}</button>{/if}
                <button class="lg-pill sm quiet" data-f onclick={() => sheet('report', friend?.id ?? '')}>{tr('Report or block')}</button>
                <button class="lg-pill sm quiet" data-f aria-pressed={social.typingOn} onclick={() => setTyping(!social.typingOn)}>{tr('Typing indicator')}: {social.typingOn ? tr('On') : tr('Off')}</button>
                {#if clearing}<button class="lg-pill sm" data-f onclick={() => { clearing = false; more = false; void clearChat(on.chat) }}>{tr('Delete the history on this device?')}</button>
                {:else if v.chat}<button class="lg-pill sm quiet" data-f onclick={() => (clearing = true)}>{tr('Clear chat (only for me)')}</button>{/if}
                {#if group}
                  {#if leaving}<button class="lg-pill sm" data-f onclick={() => { leaving = false; void leaveGroup(group.id) }}>{tf('Really leave the group {0}?', raw(group.name))}</button>
                  {:else}<button class="lg-pill sm quiet" data-f onclick={() => (leaving = true)}>{group.owner === v.me?.id ? tr('Delete group') : tr('Leave group')}</button>{/if}
                {/if}
              </div>
              {#if friend && !friend.blocked}<small class="note">{tr('A blocked person cannot reach you and is not told.')}</small>{/if}
              <div class="round">
                {#if wiping}<button class="lg-pill sm" data-f onclick={() => { wiping = false; more = false; void clearMedia() }}>{tr('Yes, clear them')}</button>
                {:else}<button class="lg-pill sm quiet" data-f onclick={() => (wiping = true)}>{tr('Clear stored photos and videos')}</button>{/if}
              </div>
            {/if}
            {#if on.friendTrophies && friend && !friend.blocked}
              <div class="safety">
                <small>{tf('Achievements: {0} of {1}', on.friendTrophies.earned, on.friendTrophies.total)}</small>
                {#each on.friendTrophies.showcase.slice(0, 3) as t}<small data-raw>{t.name} · {t.game}</small>{/each}
                {#each on.friendTrophies.latest.slice(0, 3) as t}<small data-raw>{t.name} · {t.game}</small>{/each}
              </div>
            {/if}
            {#if inviting}<Invite onsend={invite} />{/if}
            {#if friend?.blocked}
              <p class="empty">{tr('You blocked this person.')}</p>
            {:else if !v.chat}
              <div class="empty">
                <p>Chat is turned off for this profile.</p>
                <button class="lg-pill sm" data-f onclick={() => allowChat(true)}>Turn chat on</button>
              </div>
            {:else}
              {#if nights.length}
                <button class="lg-pill sm quiet night" data-f onclick={() => sheet('nights')}>{tr('Game night')} · <span data-raw>{night(nights[0].at)}</span></button>
              {/if}
              <div class="log" bind:this={log}>
                {#each shown as m (m.id)}
                  <Bubble again={again[m.id]} {m} from={group && !m.mine ? who(m.from) : ''} time={time(m.at)} name={person} onmenu={() => (menu = m.id)} onview={i => { viewing = m.id; viewAt = i }} onwebsite={() => openWeb('home')} />
                  {#if !m.gone && m.text && tagOf(m.text)?.kind === 'r' && open(tagOf(m.text)!.min)}
                    {@const min = tagOf(m.text)!.min}
                    {@const said = answered(on.messages, min)}
                    <span class="round" class:mine={m.mine}>
                      {#if !m.mine && !said}
                        <button class="lg-pill sm pri" data-f onclick={() => answer(m.text!, min, true)}>{tr('Accept')}</button>
                        <button class="lg-pill sm quiet" data-f onclick={() => answer(m.text!, min, false)}>{tr('Decline')}</button>
                      {/if}
                      {#if (m.mine || said === 'y') && roundGame(m.text)}<button class="lg-pill sm quiet" data-f onclick={() => start(m.text!)}>{tr('Start the game')}</button>{/if}
                    </span>
                  {/if}
                {:else}
                  <p class="empty">{on.loading ? 'Loading…' : 'No messages yet.'}</p>
                {/each}
              </div>
              {#if friend && social.typing[friend.id]}
                <div class="typing" role="status">{tf('{0} is typing', raw(friend.name))}<i></i><i></i><i></i></div>
              {/if}
              <TrustLine chat={on.chat} />
              {#if chat.deleting && chat.deleting.conv === on.chat}
                <div class="undo" role="status">
                  <span>{chat.deleting.all ? tr('Deleting for everyone') : tr('Deleting for you')}</span>
                  <button class="lg-pill sm" data-f onclick={undoDelete}>{tr('Undo')}</button>
                </div>
              {/if}
              <div class="send">
                <button class="lg-pill sm quiet" data-f aria-pressed={inviting} onclick={() => (inviting = !inviting)}><Icon name="pad" size={19} />{tr('Invite to a game')}</button>
                <button class="lg-pill sm quiet" data-f onclick={() => (attach = 'stickers')}><ChatIcon name="sticker" size={19} />{tr('Stickers')}</button>
                <button class="lg-pill sm quiet" data-f onclick={() => (attach = 'media')}><ChatIcon name="photo" size={19} />{tr('Photos and clips')}</button>
                <button class="lg-pill sm quiet" data-f onclick={() => (attach = 'game')}><Icon name="pad" size={19} />{tr('Send a game')}</button>
                <button class="input lg-field" data-f onclick={write}><span class:ph={!draft} data-raw>{draft || tr('Write a message')}</span></button>
                <span class="e2e"><Icon name="lock" size={16} />End-to-end encrypted</span>
              </div>
            {/if}
          {/if}
        </div>
      </div>
    {/if}
    {#if on.error}<p class="err" role="alert">{on.error}</p>{/if}
  </div>

  {#if playingFx && on.chat}<ScreenEffect fx={playingFx.fx} text={playingFx.text} ondone={() => (playingFx = null)} />{/if}
  {#if menuFor}<MessageMenu m={menuFor} onclose={shut} onview={(m, i) => { viewing = m.id; viewAt = i }} onreplay={playAgain} onreport={m => sheet('report', m.from ?? friend?.id ?? '', m.id)} />{/if}
  {#if attach && on.chat}<AttachSheet mode={attach} conv={on.chat} onclose={() => { attach = ''; setTimeout(() => focusFirst('.send [data-f]'), 40) }} onwebsite={() => openWeb('home')} />{/if}
  {#if viewed}<Viewer m={viewed} bind:at={viewAt} onclose={() => (viewing = '')} />{/if}

  {#if panel === 'group'}<NewGroup bind:this={sub} onclose={unsheet} oncreated={id => { panel = ''; openChat(id); setTimeout(() => focusFirst('.send [data-f]'), 60) }} />{/if}
  {#if panel === 'report'}<Report bind:this={sub} user={reportWho} message={reportWhat} onclose={unsheet} />{/if}
  {#if panel === 'nights' && on.chat}<GameNight bind:this={sub} conv={on.chat} group={!!group} name={person} onclose={unsheet} />{/if}

  {#if writing || adding}
    <div class="compose lg-scrim">
      <div class="sheet lg" data-ov>
        <div class="lg-title">{adding ? 'Add a friend' : tf('Message to {0}', raw(friend?.name ?? ''))}</div>
        {#if adding}<div class="lg-sub">Their account name on the website.</div>{/if}
        {#if adding}
          <div class="field lg-field"><TextCaret value={name} placeholder="Account name" /></div>
          <Keys bind:value={name} onenter={ask} max={32} phone={false} />
        {:else if effects}
          <FxPicker {draft} bind:text={fxText} bind:bubble={fxBubble} bind:screen={fxScreen} />
        {:else}
          <div class="field lg-field"><TextCaret value={draft} placeholder="Write a message" /></div>
          {#if writing}<div class="muted count" data-raw>{draft.length} / 500</div>{/if}
          <Keys bind:value={draft} onenter={submit} max={500} phone={false} />
        {/if}
        <div class="row">
          {#if writing}<button class="lg-pill quiet" data-f aria-pressed={effects} onclick={() => (effects = !effects)}><ChatIcon name="fx" size={19} />{effects ? tr('Keyboard') : tr('Effects')}</button>{/if}
          <span class="sp"></span>
          <button class="lg-pill" data-f onclick={() => { writing = false; adding = false; effects = false }}>Cancel</button>
          <button class="lg-pill pri" data-f data-default disabled={sending} onclick={adding ? ask : submit}>Send</button>
        </div>
        {#if on.error}<p class="err" role="alert">{on.error}</p>{/if}
      </div>
    </div>
  {/if}
</div>

<style>
  .fr { z-index: 60; }
  .panel { width: 1600px; height: 960px; padding: 30px 34px; display: flex; flex-direction: column; gap: 20px; }
  header, .bar, .row, .btns { display: flex; align-items: center; gap: 12px; }
  .title { font-size: 2rem; font-weight: 680; letter-spacing: -0.02em; }
  .state { display: flex; align-items: center; gap: 9px; color: var(--faint); font-size: 1rem; }
  .state i { width: 9px; height: 9px; border-radius: 50%; background: rgba(255, 255, 255, 0.3); }
  .state i.on, .av i.on { background: #6ee7a0; }
  .sp { flex: 1; }
  .cols { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(280px, 400px) 1fr; gap: 20px; }
  .list { display: flex; flex-direction: column; gap: 10px; overflow-y: auto; padding: 40px; margin: -40px; }
  .list > :global(*) { flex: none; }
  .list > :global(button.lg-pill) { white-space: normal; text-align: center; line-height: 1.2; }
  .who { display: flex; align-items: center; gap: 14px; padding: 12px 16px; border-radius: 22px; text-align: left; color: inherit; font: inherit; border: 0; }
  .who.sel { background: rgba(255, 255, 255, 0.14); }
  .av { position: relative; width: 46px; height: 46px; flex: none; border-radius: 50%; display: grid; place-items: center; background: rgba(255, 255, 255, 0.1); font-weight: 680; font-size: 1.125rem; }
  .av i { position: absolute; right: 0; bottom: 0; width: 12px; height: 12px; border-radius: 50%; background: #6b7080; box-shadow: 0 0 0 2px #151820; }
  .tx { display: flex; flex-direction: column; min-width: 0; flex: 1; }
  .tx b { font-size: 1.125rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .tx small { color: var(--faint); font-size: 0.9375rem; }
  em { font-style: normal; min-width: 28px; height: 28px; padding: 0 8px; border-radius: 14px; display: grid; place-items: center; background: var(--ac); color: #0a0c12; font-weight: 700; font-size: 0.9375rem; }
  .req { display: flex; flex-direction: column; gap: 10px; padding: 14px 16px; border-radius: 22px; }
  .note { margin: 0; color: var(--dim); font-size: 1rem; line-height: 1.45; }
  .small { font-size: 0.875rem; color: var(--faint); padding: 0 6px; }
  .chat { display: flex; flex-direction: column; min-height: 0; min-width: 0; border-radius: 28px; padding: 18px 20px; gap: 14px; }
  .bar { flex-wrap: wrap; }
  .bar b { font-size: 1.375rem; }
  .safety { display: flex; flex-direction: column; gap: 6px; padding: 14px 18px; border-radius: 18px; background: rgba(0, 0, 0, 0.28); }
  .safety p { margin: 0; font-size: 1.25rem; letter-spacing: 0.06em; font-variant-numeric: tabular-nums; word-spacing: 0.3em; }
  .safety small { color: var(--faint); }
  .log { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; padding: 14px 32px; margin: -10px -28px; }
  .send { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .send .input { flex: 1 1 100%; order: -1; }
  .send .e2e { margin-left: auto; }
  .log > .round { flex: none; margin-top: -4px; }
  .log > .round.mine { justify-content: flex-end; }
  .undo { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 14px 10px 20px; border-radius: 99px; background: rgba(0, 0, 0, 0.4); }
  .input { min-height: 62px; text-align: left; color: inherit; font: inherit; font-size: 1.125rem; padding: 0 22px; border: 0; white-space: nowrap; overflow: hidden; }
  .ph { color: var(--faint); }
  .e2e { display: flex; align-items: center; gap: 7px; color: var(--faint); font-size: 0.875rem; padding-left: 8px; }
  .empty { margin: auto; display: flex; flex-direction: column; align-items: center; gap: 14px; color: var(--dim); font-size: 1.125rem; text-align: center; }
  .empty p { margin: 0; }
  .err { margin: 0; color: #ffc2b8; }
  .compose { z-index: 80; }
  .sheet { width: 1180px; padding: 36px 40px; display: flex; flex-direction: column; gap: 16px; }
  .field { min-height: 72px; padding-top: 14px; padding-bottom: 14px; }
  
  .round { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 8px; }
  .round:empty { display: none; }
  .night { align-self: center; flex: none; }
  .typing { display: flex; align-items: center; gap: 4px; color: var(--faint); font-size: 0.9375rem; padding: 0 6px; }
  .typing i { width: 5px; height: 5px; border-radius: 50%; background: currentColor; animation: blink 1.2s infinite; }
  .typing i:first-of-type { margin-left: 4px; }
  .typing i:nth-of-type(2) { animation-delay: 0.2s; }
  .typing i:nth-of-type(3) { animation-delay: 0.4s; }
  @keyframes blink { 0%, 60%, 100% { opacity: 0.25; } 30% { opacity: 1; } }
  :global([data-motion='reduced']) .typing i { animation: none; }
  .count { align-self: flex-end; font-size: 0.8rem; font-variant-numeric: tabular-nums; }
</style>
