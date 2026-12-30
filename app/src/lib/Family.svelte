<script lang="ts">
  import TextCaret from './TextCaret.svelte'
  // Family members for the guide: the manager (first profile) gets a PIN, children get a daily time.
  import Icon from './Icon.svelte'
  import Row from './Row.svelte'
  import ParentPick from './ParentPick.svelte'
  import { adults, loadAccounts, nameOf, parentsOf } from './roles.svelte'
  import Keys from './Keys.svelte'
  import Pin from './Pin.svelte'
  import { app, addProfile, setG, toast } from './state.svelte'
  import { api } from './api'
  import { avatarGradient } from './util'
  import Avatar from './Avatar.svelte'
  import { pairs } from './Opt'
  import { raw, tr, tf } from './lang.svelte'
  import { focusFirst } from './nav'
  import { onMount } from 'svelte'
  import { askParent, askOwn, lockText } from './parent.svelte'

  let mode = $state<'list' | 'add' | 'pin'>('list')
  let name = $state('')
  let child = $state(true)
  /** parents of the child being added */
  let chosen = $state<number[]>([])
  /** the child whose parents are being chosen */
  let picking = $state<number | null>(null)
  const parentText = (id: number) => parentsOf(id).length ? tf('Parents: {0}', parentsOf(id).map(nameOf).join(', ')) : tr('No parents chosen. The PC admin manages this child.')
  async function saveParents(id: number, ids: number[]) {
    const pin = await askParent('Parent PIN', id)
    if (pin === null) return
    const r = await api.familySet(id, 'parents', ids.join(','), pin || undefined)
    if (!r.ok) toast(lockText(r) || tr('Wrong PIN'))
    await loadAccounts()
  }
  /** profile id -> 'adult' or minutes per day for a child */
  let role = $state<Record<number, string>>({})
  const members = $derived(app.profiles.filter(p => p.kind.kind === 'full' && p.id !== null))
  const manager = $derived(members[0])
  const ROLES = pairs([['adult', 'Adult'], ['60', 'Child, 1 hour a day'], ['120', 'Child, 2 hours a day'], ['180', 'Child, 3 hours a day'], ['off', 'Child, no time limit']])

  onMount(async () => {
    await loadAccounts()
    for (const p of members) {
      const s = await api.settingsGet(p.id)
      role[p.id!] = s.child === 'true' ? (s.limit ?? 'off') : 'adult'
    }
  })

  async function setRole(id: number, v: string, parents: number[] = []) {
    role[id] = v
    // the app owns these (with a parent PIN set up, they ask for it)
    const pin = await askParent('Parent PIN', id)
    if (pin === null) return
    const q = pin || undefined
    // the role last: until then the PIN asked above still counts
    await api.familySet(id, 'limit', v === 'adult' ? 'off' : v, q)
    if (v !== 'adult') {
      await api.familySet(id, 'limit_mode', 'quit', q)
      // parents chosen before stay; a new child gets the ones picked, else the family manager
      const ids = parents.length ? parents : parentsOf(id).length || manager?.id == null ? [] : [manager.id]
      if (ids.length) await api.familySet(id, 'parents', ids.join(','), q)
    }
    await api.familySet(id, 'child', String(v !== 'adult'), q)
    await loadAccounts()
  }
  async function add() {
    const n = name.trim(); if (!n) return
    const idx = await addProfile(n, false)
    if (idx < 0) return
    const p = app.profiles[idx]
    await setRole(p.id!, child ? '120' : 'adult', child ? chosen : [])
    name = ''; mode = 'list'; toast(`${n} added`)
    setTimeout(() => focusFirst('[data-default]'), 60)
  }
  async function setPin(pin: string) {
    const p = manager; if (!p) return
    // changing an existing PIN needs the old one
    const cur = p.pin ? await askOwn(p.id!, 'Enter the current PIN') : ''
    if (cur === null) { mode = 'list'; return }
    const r = await api.pinSet(p.id!, pin, cur || undefined)
    if (!r.ok) { toast(lockText(r) || 'Wrong PIN'); mode = 'list'; return }
    p.pin = 'set'; await api.familySet(null, 'pc_admin', String(p.id), pin).catch(() => {})
    mode = 'list'; toast('PIN set'); setTimeout(() => focusFirst('[data-default]'), 60)
  }
  async function clearPin() {
    const p = manager; if (!p) return
    const cur = await askOwn(p.id!, 'Enter the current PIN'); if (cur === null) return
    const r = await api.pinSet(p.id!, '', cur)
    if (!r.ok) { toast(lockText(r) || 'Wrong PIN'); return }
    p.pin = null; toast('PIN removed')
  }
  function go(m: typeof mode) { mode = m; setTimeout(() => focusFirst(m === 'pin' ? '.pin [data-default]' : '[data-default]'), 60) }
</script>

{#if mode === 'list'}
  <div class="list fade">
    {#if manager}
      <div class="mem">
        <span class="av"><Avatar id={manager.id} name={manager.name} /></span>
        <Row label="{manager.name}, family manager" desc={manager.pin ? 'Settings, approvals and extra time need the PIN.' : 'Add a PIN so only you can change settings and approve games.'} kind="button" value={manager.pin ? 'Change PIN' : 'Add a PIN'} onclick={() => go('pin')} />
      </div>
    {/if}
    {#each members.slice(1) as p (p.id)}
      <div class="mem">
        <span class="av"><Avatar id={p.id} name={p.name} /></span>
        <Row label={raw(p.name)} kind="cycle" value={role[p.id!] ?? 'adult'} options={ROLES} onchange={(v) => setRole(p.id!, String(v))} />
      </div>
      {#if (role[p.id!] ?? 'adult') !== 'adult' && adults().length > 0}
        <Row label="Parents" desc={raw(parentText(p.id!))} kind="button" value={picking === p.id ? tr('Done') : tr('Choose')} onclick={() => (picking = picking === p.id ? null : p.id)} />
        {#if picking === p.id}<ParentPick chosen={parentsOf(p.id!)} child={p.id} onpick={(ids) => saveParents(p.id!, ids)} />{/if}
      {/if}
    {/each}
  </div>
  <div class="acts">
    <button class="lg-pill lg-float" data-f onclick={() => { chosen = manager?.id != null ? [manager.id] : []; go('add') }}><Icon name="plus" size={22} />Add a family member</button>
    {#if manager?.pin}<button class="lg-pill lg-float" data-f onclick={clearPin}>Remove PIN</button>{/if}
  </div>
{:else if mode === 'add'}
  <div class="field lg-field"><span class="avm" style:background={avatarGradient(name || 'x')}>{(name || '?')[0].toUpperCase()}</span><TextCaret value={name} placeholder="Name" /></div>
  <Row label="Child" desc="Two hours a day to start with. You can change it here or in Settings." kind="toggle" on={child} onchange={(v) => (child = !!v)} />
  {#if child && adults().length > 1}<ParentPick {chosen} onpick={(ids) => (chosen = ids)} />{/if}
  <div class="acts">
    <button class="lg-pill lg-float pri" data-f data-default onclick={add}><Icon name="check" size={22} />Add</button>
    <button class="lg-pill lg-float" data-f onclick={() => go('list')}>Cancel</button>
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
  .field { height: 76px; min-height: 0; border-radius: 38px; padding: 0 30px; font-size: 1.75rem; font-weight: 600; word-break: normal; }
  .avm { width: 48px; height: 48px; border-radius: 50%; display: grid; place-items: center; font-size: 1.375rem; font-weight: 750; color: #0a0c14; margin: 0 16px 0 -14px; flex: none; }
</style>
