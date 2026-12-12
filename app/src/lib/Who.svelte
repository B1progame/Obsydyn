<script lang="ts">
  import TextCaret from './TextCaret.svelte'
  import Icon from './Icon.svelte'
  import Keys from './Keys.svelte'
  import Pin from './Pin.svelte'
  import { app, profile, chooseProfile, addProfile, closeOv, toast, gbool, pid, gs, setG } from './state.svelte'
  import { api } from './api'
  import { backHandlers } from './nav'
  import Avatar from './Avatar.svelte'
  import AvatarPicker from './AvatarPicker.svelte'
  import { t } from './i18n'

  let mode = $state<'pick' | 'add' | 'pin' | 'menu' | 'setpin'>('pick')
  let guest = $state(false)
  let name = $state('')
  let target = $state(-1)
  // a new profile starts with a random drawn picture; Picture changes it
  const randomPic = () => 'a' + String(1 + Math.floor(Math.random() * 120)).padStart(3, '0')
  let pic = $state(randomPic())
  let picking = $state<'new' | number | null>(null)
  let pinCmp: ReturnType<typeof Pin> | undefined = $state()

  const isGuest = (i: number) => app.profiles[i].kind.kind === 'guest'
  const temp = (i: number) => { const k = app.profiles[i].kind; return k.kind === 'guest' && k.temporary }

  async function pick(i: number) {
    if (app.profiles[i].id !== pid() && app.running.length && !gbool('allow_switch')) { toast('Close the running game before switching profile.'); return }
    if (app.profiles[i].pin) { target = i; mode = 'pin'; return }
    await go(i)
  }
  async function go(i: number) { await chooseProfile(i); closeOv('who') }
  function checkPin(p: string) { if (p === app.profiles[target].pin) go(target); else pinCmp?.wrong() }
  async function create() {
    const n = name.trim() || (guest ? 'Guest' : 'Player')
    const i = await addProfile(n, guest)
    await setG('avatar:' + app.profiles[i].id, pic)
    name = ''; mode = 'pick'; pic = randomPic()
    await go(i)
  }
  async function keep(i: number) { const id = app.profiles[i].id!; await api.keepGuest(id); app.profiles[i].kind = { kind: 'guest', temporary: false }; toast('Guest kept'); mode = 'pick' }
  async function remove(i: number) {
    const id = app.profiles[i].id!
    await api.deleteProfile(id)
    const cur = pid(); app.profiles.splice(i, 1)
    app.prof = Math.max(0, app.profiles.findIndex(p => p.id === cur)); mode = 'pick'
    toast('Profile removed')
  }
  function back() { if (picking !== null) picking = null; else if (mode !== 'pick') mode = 'pick'; else if (app.profiles.length) closeOv('who') }
  $effect(() => { backHandlers.who = back; return () => { delete backHandlers.who } })
</script>

<div class="who" data-ov>
  {#if mode === 'pick'}
    <div class="h1 title">{t('who')}</div>
    <div class="row">
      {#each app.profiles as p, i (p.id)}
        <button class="prof plain" data-f data-default={i === app.prof ? '' : undefined} onclick={() => pick(i)} onoptions={() => { target = i; mode = 'menu' }}>
          <span class="av"><Avatar id={p.id} name={p.name} />{#if p.pin}<i class="lk"><Icon name="lock" size={18} /></i>{/if}</span>
          <span class="nm">{p.name}</span>
          {#if isGuest(i)}<span class="tag">{temp(i) ? 'Temporary guest' : 'Guest'}</span>{/if}
        </button>
      {/each}
      <button class="prof plain" data-f onclick={() => { guest = false; mode = 'add' }}><span class="av add"><Icon name="plus" size={54} sw={1.3} /></span><span class="nm">{t('addProfile')}</span></button>
      <button class="prof plain" data-f onclick={() => { guest = true; mode = 'add' }}><span class="av add"><Icon name="user" size={54} sw={1.3} /></span><span class="nm">{t('addGuest')}</span></button>
    </div>
    <div class="hint muted">Press O on a profile for PIN, keep or remove.</div>
  {:else if mode === 'add'}
    <div class="h1 title">{guest ? t('addGuest') : t('addProfile')}</div>
    <div class="field glass"><span class="avm"><Avatar name={name} {pic} /></span><TextCaret value={name} placeholder={guest ? 'Guest name' : 'Name'} /></div>
    <div class="acts">
      <button class="btn primary" data-f data-default onclick={create}><Icon name="check" size={24} />{guest ? 'Add guest' : 'Create profile'}</button>
      <button class="btn" data-f onclick={() => (picking = 'new')}><Icon name="image" size={24} />Picture</button>
      <button class="btn" data-f onclick={() => { name = ''; mode = 'pick' }}>Cancel</button>
    </div>
    <Keys bind:value={name} onenter={create} max={16} />
    <div class="muted small">{guest ? 'Guests have no store logins and are removed when you are done, unless you keep them.' : 'Profiles keep their own saves, look, favourites and play time.'}</div>
  {:else if mode === 'pin'}
    <Pin bind:this={pinCmp} title="Enter the PIN for {app.profiles[target].name}" onsubmit={checkPin} oncancel={() => (mode = 'pick')} />
  {:else if mode === 'setpin'}
    <Pin title="Choose a PIN for {app.profiles[target].name}" onsubmit={async (code: string) => { const p = app.profiles[target]; p.pin = code; await api.settingsSet(p.id, 'pin', code); toast('PIN set'); mode = 'pick' }} oncancel={() => (mode = 'menu')} />
  {:else if mode === 'menu'}
    <div class="h1 title">{app.profiles[target].name}</div>
    <div class="menu">
      {#if temp(target)}<button class="btn" data-f data-default onclick={() => keep(target)}><Icon name="heart" size={24} />{t('keep')}</button>{/if}
      <button class="btn" data-f data-default={temp(target) ? undefined : ''} onclick={async () => { const p = app.profiles[target]; if (!p.pin) { mode = 'setpin'; return } p.pin = null; await api.settingsSet(p.id, 'pin', ''); toast('PIN removed'); mode = 'pick' }}><Icon name="lock" size={24} />{app.profiles[target].pin ? 'Remove PIN' : 'Protect with PIN'}</button>
      <button class="btn" data-f onclick={() => (picking = target)}><Icon name="image" size={24} />Change picture</button>
      {#if app.profiles.length > 1}<button class="btn danger" data-f onclick={() => remove(target)}><Icon name="x" size={24} />{t('remove')}</button>{/if}
    </div>
  {/if}
</div>

{#if picking !== null}
  <AvatarPicker value={picking === 'new' ? pic : gs('avatar:' + app.profiles[picking].id, '')} oncancel={() => (picking = null)} onpick={async v => { if (picking === 'new') pic = v; else if (picking !== null) { await setG('avatar:' + app.profiles[picking].id, v); mode = 'pick' } picking = null }} />
{/if}

<style>
  .who { position: absolute; inset: 0; z-index: 70; background: rgba(4, 5, 9, 0.82); backdrop-filter: blur(40px) saturate(1.3); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 44px; animation: in 0.4s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .title { font-size: 3rem; text-align: center; }
  .row { display: flex; gap: 52px; flex-wrap: wrap; justify-content: center; max-width: 1500px; }
  .prof { display: flex; flex-direction: column; align-items: center; gap: 16px; width: 200px; padding: 14px; border-radius: 34px; }
  .prof:focus { transform: scale(1.08); background: rgba(255, 255, 255, 0.06); box-shadow: none; }
  .av { position: relative; overflow: visible; width: 168px; height: 168px; border-radius: 50%; display: grid; place-items: center; font-size: 4rem; font-weight: 750; color: #0a0c14; text-shadow: 0 2px 0 rgba(255, 255, 255, 0.4); transition: box-shadow 0.3s; }
  .prof:focus .av { box-shadow: 0 0 0 5px #fff, 0 0 0 11px rgba(255, 255, 255, 0.16), 0 0 80px color-mix(in srgb, var(--ac) 50%, transparent); }
  .av.add { background: rgba(255, 255, 255, 0.07); border: 2px dashed rgba(255, 255, 255, 0.28); color: var(--ink); text-shadow: none; }
  .lk { position: absolute; right: 2px; bottom: 6px; width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; background: #0a0c14; color: #fff; }
  .nm { font-size: 1.5rem; font-weight: 650; }
  .tag { font-size: 0.875rem; font-weight: 650; padding: 4px 12px; border-radius: 12px; background: rgba(255, 255, 255, 0.12); color: var(--dim); margin-top: -6px; }
  .hint { font-size: 1.0625rem; }
  .field { min-width: 560px; height: 84px; border-radius: 42px; display: flex; align-items: center; padding: 0 36px; font-size: 2rem; font-weight: 600; }
  .avm { position: relative; width: 52px; height: 52px; border-radius: 50%; display: grid; place-items: center; font-size: 1.5rem; font-weight: 750; color: #0a0c14; margin: 0 18px 0 -16px; flex: none; }
  .menu, .acts { display: flex; gap: 16px; }
  .small { font-size: 1.0625rem; max-width: 700px; text-align: center; }
</style>
