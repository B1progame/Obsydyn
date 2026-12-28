<script lang="ts">
  // The party page: up to five people talking. Joining or starting one is what opens the microphone.
  import { onMount } from 'svelte'
  import { tr, tf, raw } from '../lang.svelte'
  import { closeOv } from '../state.svelte'
  import { focusFirst } from '../nav'
  import { on } from '../online.svelte'
  import { party } from './web/call/party.svelte'
  import { createParty, joinParty, leaveParty, declineParty, inviteMore, muteParty as toggleMute, partyCamera as toggleCamera, partyShare as toggleShare, loadParties } from './act'
  import { remote, send } from './remote.svelte'
  import { speaking } from './web/call/speaking.svelte'
  import { app as me, nameOf } from './web/call/state.svelte'
  import { callsWork, prefs, refresh, setOverGame, setPref, startCalls } from './calls.svelte'
  import Picture from './Picture.svelte'
  import NoiseSwitch from './NoiseSwitch.svelte'
  import VoiceFx from './VoiceFx.svelte'
  import { voiceOn } from './voicefxstate.svelte'

  let picked = $state<string[]>([])
  let learning = $state(false)
  let own = $state<MediaDeviceInfo[]>([])
  // with the engine, the microphones are the ones it sees
  const devices = $derived(remote.on ? remote.devices : own)
  const share = $derived(remote.on || (typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia))
  const room = $derived(party.rooms.find(r => r.id === party.id))
  const joined = $derived(room?.members.filter(m => m.joined) ?? [])
  const invites = $derived(party.rooms.filter(r => r.id !== party.id))
  const free = $derived(me.friends.filter(f => !room?.members.some(m => m.id === f.id)))
  const max = $derived(4 - (room ? room.members.length - 1 : 0))

  onMount(() => {
    void (async () => {
      await startCalls()
      if (await refresh()) await loadParties().catch(() => {})
      if (remote.on) void send('refresh')
      else own = (await navigator.mediaDevices?.enumerateDevices().catch(() => [])) ?? []
      focusFirst()
    })()
    const key = (e: KeyboardEvent) => {
      if (!learning) return
      e.preventDefault(); e.stopPropagation()
      learning = false
      setPref('ptt', e.code === 'Escape' ? '' : e.code)
    }
    addEventListener('keydown', key, true)
    return () => removeEventListener('keydown', key, true)
  })

  const pick = (id: string) => (picked = picked.includes(id) ? picked.filter(x => x !== id) : picked.length < max ? [...picked, id] : picked)
  async function start(video = false) { const ids = [...picked]; picked = []; await createParty(ids, video) }
  async function invite() { const ids = [...picked]; picked = []; await inviteMore(ids) }
  function next(kind: 'mic' | 'speaker') {
    const list = devices.filter(d => d.kind === (kind === 'mic' ? 'audioinput' : 'audiooutput') && d.deviceId !== 'default' && d.deviceId !== 'communications')
    const at = list.findIndex(d => d.deviceId === prefs[kind])
    setPref(kind, list[at + 1]?.deviceId ?? '')
  }
  const label = (id: string) => devices.find(d => d.deviceId === id)?.label || tr('System default')
  const volume = (id: string, d: number) => (prefs.volume[id] = Math.min(1, Math.max(0, (prefs.volume[id] ?? 1) + d)))
</script>

<div class="scrim lg-scrim">
  <div class="page lg" data-ov>
    <header>
      <div class="lg-title">{tr('Party')}</div>
      <button class="lg-pill sm" data-f data-default onclick={() => closeOv('talk')}>{tr('Close')}</button>
    </header>

    {#if !callsWork()}
      <p>{tr('This system cannot make calls inside Obsydyn. They work on the website.')}</p>
    {:else if !on.v?.chat || !on.v?.linked}
      <p>{tr('Calls need a linked account with chat.')}</p>
    {:else if party.id}
      <ul>
        {#each joined as m (m.id)}
          <li class:talk={speaking[m.id]}>
            <span class="face" data-raw>{m.displayName.slice(0, 1).toUpperCase()}</span>
            <b data-raw>{m.displayName}</b>
            {#if m.id === me.user?.id ? voiceOn() : party.voiced[m.id]}<small>{tr('Voice changed')}</small>{/if}
            {#if m.id !== me.user?.id}
              <span class="vol">
                <button class="lg-pill sm quiet" data-f aria-label={tf('Quieter: {0}', raw(m.displayName))} onclick={() => volume(m.id, -0.1)}>−</button>
                <small data-raw>{Math.round((prefs.volume[m.id] ?? 1) * 100)} %</small>
                <button class="lg-pill sm quiet" data-f aria-label={tf('Louder: {0}', raw(m.displayName))} onclick={() => volume(m.id, 0.1)}>+</button>
              </span>
            {:else}<small>{party.muted ? tr('Microphone off') : tr('Microphone on')}</small>{/if}
            {#each (party.streams[m.id] ?? []).filter(s => s.getVideoTracks().length) as s (s.id)}<div class="pic"><Picture stream={s} label={m.displayName} /></div>{/each}
            {#if m.id === me.user?.id && party.local && (party.camera || party.sharing)}<div class="pic"><Picture stream={party.local} mirror={party.camera && !party.sharing} label={tr('Your picture')} /></div>{/if}
          </li>
        {/each}
      </ul>
      <div class="acts">
        <button class="lg-pill" data-f aria-pressed={party.muted} onclick={toggleMute}>{party.muted ? tr('Turn microphone on') : tr('Mute')}</button>
        <button class="lg-pill" data-f aria-pressed={party.camera} onclick={toggleCamera}>{party.camera ? tr('Turn camera off') : tr('Turn camera on')}</button>
        {#if share}<button class="lg-pill" data-f aria-pressed={party.sharing} onclick={() => toggleShare()}>{party.sharing ? tr('Stop sharing') : tr('Share screen')}</button>{/if}
        <VoiceFx />
        <button class="lg-pill danger" data-f onclick={() => leaveParty()}>{tr('Leave')}</button>
      </div>
      {#if free.length && max > 0}
        <h3>{tr('Invite more')}</h3>
        <div class="acts">
          {#each free as f (f.id)}<button class="lg-pill sm" class:pri={picked.includes(f.id)} data-f aria-pressed={picked.includes(f.id)} onclick={() => pick(f.id)}><span data-raw>{f.displayName}</span></button>{/each}
          {#if picked.length}<button class="lg-pill sm pri" data-f onclick={invite}>{tr('Invite')}</button>{/if}
        </div>
      {/if}
    {:else}
      {#each invites as r (r.id)}
        <div class="invite">
          <span>{tf('{0} invites you to a party', nameOf(r.host) || raw(r.members.find(m => m.id === r.host)?.displayName ?? ''))}</span>
          <button class="lg-pill sm pri" data-f disabled={party.busy} onclick={() => joinParty(r.id, false)}>{tr('Join')}</button>
          <button class="lg-pill sm quiet" data-f disabled={party.busy} onclick={() => joinParty(r.id, true)}>{tr('Join with camera')}</button>
          <button class="lg-pill sm quiet" data-f onclick={() => declineParty(r.id)}>{tr('Decline')}</button>
        </div>
      {/each}
      <h3>{tr('Start a party')}</h3>
      {#if !me.friends.length}<p>{tr('Add a friend first.')}</p>{/if}
      <div class="acts">
        {#each me.friends as f (f.id)}<button class="lg-pill sm" class:pri={picked.includes(f.id)} data-f aria-pressed={picked.includes(f.id)} onclick={() => pick(f.id)}><span data-raw>{f.displayName}</span></button>{/each}
      </div>
      <div class="acts"><button class="lg-pill pri" data-f disabled={!picked.length || party.busy} onclick={() => start()}>{tr('Start and turn microphone on')}</button><button class="lg-pill quiet" data-f disabled={!picked.length || party.busy} onclick={() => start(true)}>{tr('Start with camera')}</button></div>
    {/if}

    {#if callsWork()}
      <div class="set">
        <NoiseSwitch small hint />
        {#if !party.id}<VoiceFx small test />{/if}
        <button class="lg-pill sm quiet" data-f onclick={() => next('mic')}>{tr('Microphone')}: <span data-raw>{label(prefs.mic)}</span></button>
        <button class="lg-pill sm quiet" data-f onclick={() => next('speaker')}>{tr('Loudspeaker')}: <span data-raw>{label(prefs.speaker)}</span></button>
        <button class="lg-pill sm quiet" data-f onclick={() => (learning = true)}>
          {#if learning}{tr('Press a key (Esc: off)')}{:else}{tr('Push to talk')}: <span data-raw>{prefs.ptt ? prefs.ptt.replace(/^Key|^Digit/, '') : tr('Off')}</span>{/if}
        </button>
        <button class="lg-pill sm quiet" data-f aria-pressed={prefs.overGame} onclick={() => setOverGame(!prefs.overGame)}>{tr('Call notices over games')}: {prefs.overGame ? tr('On') : tr('Off')}</button>
      </div>
    {/if}
  </div>
</div>

<style>
  .scrim { position: fixed; inset: 0; z-index: 90; display: grid; place-items: center; }
  .page { width: min(60rem, 94%); max-height: 90%; overflow: auto; border-radius: 32px; padding: 28px 32px; display: flex; flex-direction: column; gap: 16px; }
  header { display: flex; justify-content: space-between; align-items: center; gap: 16px; }
  h3, p { margin: 0; }
  ul { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr)); gap: 12px; }
  li { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 16px; border-radius: 22px; background: rgba(255, 255, 255, 0.05); }
  .face { width: 64px; height: 64px; border-radius: 50%; display: grid; place-items: center; font-size: 1.5rem; font-weight: 700; background: rgba(255, 255, 255, 0.1); }
  li.talk .face { box-shadow: 0 0 0 3px rgba(120, 230, 160, 0.85); }
  .vol { display: flex; align-items: center; gap: 8px; }
  .pic { width: 100%; aspect-ratio: 16 / 9; }
  .acts, .set, .invite { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
  .set { margin-top: 8px; }
  .lg-pill { text-align: center; }
</style>
