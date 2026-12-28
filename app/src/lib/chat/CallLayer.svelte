<script lang="ts">
  // Above every page: the ringing screen, the running call, the small party bar and everybody's sound.
  import { untrack } from 'svelte'
  import { tr, tf, raw } from '../lang.svelte'
  import { app, openOv, closeOv, hasOv, toast } from '../state.svelte'
  import { backHandlers, focusFirst } from '../nav'
  import { call } from './web/call/call.svelte'
  import { party } from './web/call/party.svelte'
  import { acceptCall, declineCall, hangup, toggleMute, toggleCamera, toggleShare, leaveParty, muteParty } from './act'
  import { remote } from './remote.svelte'
  import { ring, ringOn } from './web/call/ring'
  import { speaking, listen } from './web/call/speaking.svelte'
  import { nameOf, app as me } from './web/call/state.svelte'
  import { busy, mutedFriend, quietNow } from './calls.svelte'
  import { t } from './web/call/i18n.svelte'
  import Voice from './Voice.svelte'
  import Picture from './Picture.svelte'
  import NoiseSwitch from './NoiseSwitch.svelte'
  import VoiceFx from './VoiceFx.svelte'
  import { voiceOn, voiceOver } from './voicefxstate.svelte'

  const name = $derived(nameOf(call.peerId))
  /** undisturbed, muted or a game in front: a call only says so quietly */
  const quiet = $derived(call.phase === 'in' && quietNow(call.peerId))
  const full = $derived(call.phase !== 'idle' && !call.mini && !quiet)
  const share = $derived(remote.on || (typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia))
  const pictures = $derived(call.remote.filter(s => s.getVideoTracks().length))
  const sounds = $derived([
    ...call.remote.filter(s => s.getAudioTracks().length).map(stream => ({ stream, user: call.peerId })),
    ...Object.entries(party.streams).flatMap(([user, list]) => list.filter(s => s.getAudioTracks().length).map(stream => ({ stream, user }))),
  ])
  /** open from the person's press on call, accept or join until the end of it */
  const micOpen = $derived((call.phase !== 'idle' && call.phase !== 'in' && !call.muted) || (!!party.local && !party.muted))
  const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

  // a full call screen is an overlay like any other: focus stays inside, Back only makes it small
  $effect(() => {
    if (full && !hasOv('call')) { openOv('call'); setTimeout(() => focusFirst(), 60) }
    else if (!full && hasOv('call')) closeOv('call')
  })
  backHandlers.call = () => { if (call.phase !== 'in') call.mini = true }

  let said = ''
  $effect(() => {
    if (quiet && !mutedFriend(call.peerId) && said !== call.peerId) { said = call.peerId; toast(tf('{0} is calling', raw(name)), 8000) }
    if (call.phase === 'idle') said = ''
  })
  // also while minimised: a call must be heard there. It ends with the phase, not with the window.
  $effect(() => {
    if (!ringOn() || quiet) return
    if (call.phase === 'in') return ring('in')
    if (call.phase === 'out') return ring('out')
  })
  $effect(() => { if (call.notice) { toast(t(call.notice)); call.notice = '' } })
  // a voice effect ends with the call or party, unless the person asked to keep it
  const idle = $derived(call.phase === 'idle' && !party.id)
  $effect(() => { if (idle) untrack(voiceOver) })

  // who speaks, for the speaking rings
  function hear(_: Element, v: { user: string; stream: MediaStream }) {
    const stop = listen(v.user, v.stream)
    return { destroy: stop }
  }
  $effect(() => { if (!remote.on && party.local && !party.muted && me.user) return listen(me.user.id, party.local) })
</script>

{#each sounds as v (v.stream.id)}<span hidden use:hear={v}><Voice stream={v.stream} user={v.user} /></span>{/each}

{#if micOpen}
  <div class="live lg" role="status"><i></i>{tr('Microphone on')}</div>
{/if}

{#if full}
  <div class="scrim lg-scrim">
    <div class="screen lg" data-ov>
      <div class="lg-title">{raw(name)}</div>
      <p role="status">
        {#if call.phase === 'in'}{call.video ? tr('Video call') : tr('Voice call')}
        {:else if call.phase === 'out'}{call.ringing ? tr('Ringing…') : tr('Calling…')}
        {:else if call.phase === 'connecting'}{tr('Connecting…')}
        {:else}<span data-raw>{clock(call.seconds)}</span>{#if call.peerMuted}<span> · {tr('Microphone off')}</span>{/if}{#if voiceOn()}<span>&nbsp;· {tr('Voice changed')}</span>{/if}{#if call.peerVoice}<span>&nbsp;· {tf('{0}: voice changed', raw(name))}</span>{/if}{#if call.unstable}<span> · {tr('Unstable connection')}</span>{/if}{/if}
      </p>

      {#if pictures.length || (call.local && (call.camera || call.sharing))}
        <div class="stage">
          {#each pictures as s (s.id)}<div class="main"><Picture stream={s} label={name} /></div>{/each}
          {#if call.local && (call.camera || call.sharing)}<div class="own"><Picture stream={call.local} mirror={call.camera && !call.sharing} label={tr('Your picture')} /></div>{/if}
        </div>
      {:else}
        <span class="face" class:talk={speaking[call.peerId]} data-raw>{name.slice(0, 1).toUpperCase()}</span>
      {/if}

      <div class="acts">
        {#if call.phase === 'in'}
          <button class="lg-pill pri" data-f data-default onclick={() => acceptCall()}>{tr('Accept')}</button>
          <button class="lg-pill danger" data-f onclick={() => declineCall()}>{tr('Decline')}</button>
        {:else}
          <button class="lg-pill" data-f aria-pressed={call.muted} onclick={toggleMute}>{call.muted ? tr('Turn microphone on') : tr('Mute')}</button>
          <button class="lg-pill" data-f aria-pressed={call.camera} onclick={toggleCamera}>{call.camera ? tr('Turn camera off') : tr('Turn camera on')}</button>
          {#if share && call.phase === 'active'}<button class="lg-pill" data-f aria-pressed={call.sharing} onclick={() => toggleShare()}>{call.sharing ? tr('Stop sharing') : tr('Share screen')}</button>{/if}
          <NoiseSwitch />
          <VoiceFx />
          <button class="lg-pill danger" data-f data-default onclick={() => hangup()}>{tr('Hang up')}</button>
          <button class="lg-pill quiet" data-f onclick={() => (call.mini = true)}>{tr('Make small')}</button>
        {/if}
      </div>
    </div>
  </div>
{/if}

{#if quiet}
  <div class="bar lg">
    <span>{tf('{0} is calling', raw(name))}</span>
    <button class="lg-pill sm" data-f onclick={() => acceptCall()}>{tr('Accept')}</button>
    <button class="lg-pill sm quiet" data-f onclick={() => declineCall()}>{tr('Decline')}</button>
  </div>
{:else if call.phase !== 'idle' && call.mini}
  <div class="bar lg">
    <span><b data-raw>{name}</b> <small data-raw>{call.phase === 'active' ? clock(call.seconds) : ''}</small>{#if voiceOn()} <small>{tr('Voice changed')}</small>{/if}{#if call.peerVoice} <small>{tf('{0}: voice changed', raw(name))}</small>{/if}</span>
    <button class="lg-pill sm" data-f onclick={() => (call.mini = false)}>{tr('Show call')}</button>
    <button class="lg-pill sm" data-f aria-pressed={call.muted} onclick={toggleMute}>{call.muted ? tr('Turn microphone on') : tr('Mute')}</button>
    <button class="lg-pill sm danger" data-f onclick={() => hangup()}>{tr('Hang up')}</button>
  </div>
{:else if party.id && !hasOv('talk') && !app.ov.length}
  <div class="bar lg">
    <span><b>{tr('Party')}</b></span>
    <button class="lg-pill sm" data-f onclick={() => openOv('talk')}>{tr('Show party')}</button>
    <button class="lg-pill sm" data-f aria-pressed={party.muted} onclick={muteParty}>{party.muted ? tr('Turn microphone on') : tr('Mute')}</button>
    <button class="lg-pill sm danger" data-f onclick={() => leaveParty()}>{tr('Leave')}</button>
  </div>
{/if}

<style>
  .scrim { position: fixed; inset: 0; z-index: 190; display: grid; place-items: center; }
  .screen { width: min(62rem, 94%); max-height: 94%; overflow: auto; border-radius: 32px; padding: 32px; display: flex; flex-direction: column; align-items: center; gap: 16px; text-align: center; }
  .screen p { margin: 0; opacity: 0.8; }
  .face { width: 128px; height: 128px; border-radius: 50%; display: grid; place-items: center; font-size: 3rem; font-weight: 700; background: rgba(255, 255, 255, 0.1); transition: box-shadow 0.2s; }
  .face.talk { box-shadow: 0 0 0 4px rgba(120, 230, 160, 0.85); }
  .stage { position: relative; width: 100%; height: 560px; display: flex; gap: 12px; }
  .main { flex: 1; min-width: 0; }
  .own { position: absolute; right: 12px; bottom: 12px; width: 26%; height: 30%; }
  .acts { display: flex; flex-wrap: wrap; justify-content: center; gap: 12px; }
  .bar { position: fixed; left: 50%; bottom: 72px; translate: -50% 0; z-index: 180; display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 12px; padding: 10px 16px; border-radius: 99px; max-width: 94%; }
  .live { position: fixed; right: 20px; bottom: 20px; z-index: 200; display: flex; align-items: center; gap: 8px; padding: 8px 14px; border-radius: 99px; font-size: 0.875rem; pointer-events: none; }
  .live i { width: 9px; height: 9px; border-radius: 50%; background: #ff9f43; }
  @media (prefers-reduced-motion: reduce) { .face { transition: none; } }
</style>
