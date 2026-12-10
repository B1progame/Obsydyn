<script lang="ts">
  // Family members for the guide: the manager (first profile) gets a PIN, children get a daily time.
  import Icon from './Icon.svelte'
  import Row from './Row.svelte'
  import Keys from './Keys.svelte'
  import Pin from './Pin.svelte'
  import { app, addProfile, setG, toast } from './state.svelte'
  import { api } from './api'
  import { avatarGradient } from './util'
  import Avatar from './Avatar.svelte'
  import { pairs } from './Opt'
  import { focusFirst } from './nav'
  import { onMount } from 'svelte'

  let mode = $state<'list' | 'add' | 'pin'>('list')
  let name = $state('')
  let child = $state(true)
  /** profile id -> 'adult' or minutes per day for a child */
  let role = $state<Record<number, string>>({})
  const members = $derived(app.profiles.filter(p => p.kind.kind === 'full' && p.id !== null))
  const manager = $derived(members[0])
  const ROLES = pairs([['adult', 'Adult'], ['60', 'Child, 1 hour a day'], ['120', 'Child, 2 hours a day'], ['180', 'Child, 3 hours a day'], ['off', 'Child, no time limit']])

  onMount(async () => {
    for (const p of members) {
      const s = await api.settingsGet(p.id)
      role[p.id!] = s.child === 'true' ? (s.limit ?? 'off') : 'adult'
    }
  })

  async function setRole(id: number, v: string) {
    role[id] = v
    await api.settingsSet(id, 'child', String(v !== 'adult'))
    await api.settingsSet(id, 'limit', v === 'adult' ? 'off' : v)
    if (v !== 'adult') await api.settingsSet(id, 'limit_mode', 'quit')
  }
  async function add() {
    const n = name.trim(); if (!n) return
    const idx = await addProfile(n, false)
    const p = app.profiles[idx]
    await setRole(p.id!, child ? '120' : 'adult')
    name = ''; mode = 'list'; toast(`${n} added`)
    setTimeout(() => focusFirst('[data-default]'), 60)
  }
  async function setPin(pin: string) {
    const p = manager; if (!p) return
    p.pin = pin; await api.settingsSet(p.id, 'pin', pin); await setG('family_manager', String(p.id))
    mode = 'list'; toast('PIN set'); setTimeout(() => focusFirst('[data-default]'), 60)
  }
  async function clearPin() { const p = manager; if (!p) return; p.pin = null; await api.settingsSet(p.id, 'pin', ''); toast('PIN removed') }
  function go(m: typeof mode) { mode = m; setTimeout(() => focusFirst(m === 'pin' ? '.pin [data-default]' : '[data-default]'), 60) }
</script>

{#if mode === 'list'}
  <div class="list">
    {#if manager}
      <div class="mem">
        <span class="av"><Avatar id={manager.id} name={manager.name} /></span>
        <Row label="{manager.name}, family manager" desc={manager.pin ? 'Settings, approvals and extra time need the PIN.' : 'Add a PIN so only you can change settings and approve games.'} kind="button" value={manager.pin ? 'Change PIN' : 'Add a PIN'} onclick={() => go('pin')} />
      </div>
    {/if}
    {#each members.slice(1) as p (p.id)}
      <div class="mem">
        <span class="av"><Avatar id={p.id} name={p.name} /></span>
        <Row label={p.name} kind="cycle" value={role[p.id!] ?? 'adult'} options={ROLES} onchange={(v) => setRole(p.id!, String(v))} />
      </div>
    {/each}
  </div>
  <div class="acts">
    <button class="btn" data-f onclick={() => go('add')}><Icon name="plus" size={22} />Add a family member</button>
    {#if manager?.pin}<button class="btn" data-f onclick={clearPin}>Remove PIN</button>{/if}
  </div>
{:else if mode === 'add'}
  <div class="field"><span class="avm" style:background={avatarGradient(name || 'x')}>{(name || '?')[0].toUpperCase()}</span><span class:ph={!name}>{name || 'Name'}</span><i class="caret"></i></div>
  <Row label="Child" desc="Two hours a day to start with. You can change it here or in Settings." kind="toggle" on={child} onchange={(v) => (child = !!v)} />
  <div class="acts">
    <button class="btn primary" data-f data-default onclick={add}><Icon name="check" size={22} />Add</button>
    <button class="btn" data-f onclick={() => go('list')}>Cancel</button>
  </div>
  <Keys bind:value={name} onenter={add} max={16} />
{:else}
  <Pin title="Choose a 4-digit PIN for {manager?.name}" onsubmit={setPin} oncancel={() => go('list')} />
{/if}

<style>
  .list { display: flex; flex-direction: column; gap: 10px; max-height: 420px; overflow: auto; }
  .mem { display: flex; align-items: center; gap: 16px; }
  .mem :global(.srow) { flex: 1; }
  .av { position: relative; overflow: hidden; width: 56px; height: 56px; border-radius: 50%; flex: none; display: grid; place-items: center; font-size: 1.5rem; font-weight: 750; color: #0a0c14; }
  .acts { display: flex; gap: 14px; }
  .field { height: 76px; border-radius: 38px; background: rgba(255, 255, 255, 0.08); display: flex; align-items: center; padding: 0 30px; font-size: 1.75rem; font-weight: 600; }
  .avm { width: 48px; height: 48px; border-radius: 50%; display: grid; place-items: center; font-size: 1.375rem; font-weight: 750; color: #0a0c14; margin: 0 16px 0 -14px; flex: none; }
  .ph { color: var(--dim); }
  .caret { width: 3px; height: 34px; background: var(--ac); margin-left: 4px; animation: bl 1s steps(2) infinite; }
  @keyframes bl { 50% { opacity: 0; } }
</style>
