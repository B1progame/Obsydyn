<script lang="ts">
  // Accounts in Settings, Profiles: who is an adult, a child and the PC admin, and which adults are the parents
  // of which child. A parent manages only their own children; the PC admin owns Obsydyn's settings, updates and
  // extras and sees nothing private of other adults. Every change asks the PIN of whoever may make it.
  import TextCaret from './TextCaret.svelte'
  import Icon from './Icon.svelte'
  import Row from './Row.svelte'
  import ParentPick from './ParentPick.svelte'
  import PinHint from './PinHint.svelte'
  import Keys from './Keys.svelte'
  import { app, addProfile, toast, pid } from './state.svelte'
  import { api } from './api'
  import { askParent, lockText } from './parent.svelte'
  import { acct, loadAccounts, adults, children, parentsOf, nameOf, canManage, isAdmin, roleOf } from './roles.svelte'
  import { tr, tf, raw } from './lang.svelte'
  import { focusFirst } from './nav'
  import { onMount } from 'svelte'

  let mode = $state<'list' | 'add' | 'parents'>('list')
  let adding = $state<'adult' | 'child'>('adult')
  let name = $state('')
  let kid = $state<number | null>(null)
  let chosen = $state<number[]>([])
  const me = $derived(pid())
  const iAmAdmin = $derived(isAdmin(me))
  const myRole = $derived(roleOf(me))

  onMount(() => { loadAccounts() })
  // scoped: the category in the Settings sidebar is a data-default too and would take the focus
  function go(m: typeof mode) { mode = m; setTimeout(() => focusFirst(m === 'list' ? '.accsub [data-f]' : '.accsub [data-default]'), 60) }

  const parentNames = (id: number) => {
    const p = parentsOf(id)
    return p.length ? tf('Parents: {0}', p.map(nameOf).join(', ')) : tr('No parents chosen. The PC admin manages this child.')
  }

  async function makeAdmin(id: number) {
    const ok = await famSetAdmin(id)
    if (ok) toast(tf('{0} is the PC admin now', nameOf(id)), 3600, 'family')
  }
  async function famSetAdmin(id: number) {
    const pin = await askParent('PIN of the PC admin', -1)
    if (pin === null) return false
    const r = await api.familySet(null, 'pc_admin', String(id), pin || undefined)
    if (!r.ok) { toast(lockText(r) || tr('Wrong PIN')); return false }
    await loadAccounts(); return true
  }

  function openParents(id: number) { kid = id; chosen = [...parentsOf(id)]; go('parents') }
  // a new child starts with the signed-in adult as parent; more can be switched on before adding
  function openAdd(kind: 'adult' | 'child') { adding = kind; name = ''; const first = isAdultMe() ? me : acct.admin; chosen = first === null ? [] : [first]; go('add') }
  async function saveParents() {
    if (kid === null) return
    const pin = await askParent('Parent PIN', kid)
    if (pin === null) return
    const r = await api.familySet(kid, 'parents', chosen.join(','), pin || undefined)
    if (!r.ok) { toast(lockText(r) || tr('Wrong PIN')); return }
    await loadAccounts(); toast(tr('Parents saved'), 3000, 'family'); go('list')
  }
  async function makeAdult(id: number) {
    const pin = await askParent('Parent PIN', id)
    if (pin === null) return
    const r = await api.familySet(id, 'child', 'false', pin || undefined)
    if (!r.ok) { toast(lockText(r) || tr('Wrong PIN')); return }
    await loadAccounts(); toast(tf('{0} is an adult now', nameOf(id)), 3000, 'family'); go('list')
  }

  async function add() {
    const n = name.trim(); if (!n) return
    const idx = await addProfile(n, false)
    if (idx < 0) return
    const id = app.profiles[idx].id!
    if (adding === 'child') {
      // the signed-in adult becomes the parent; the PIN of that adult confirms it once
      const pin = await askParent('Parent PIN', id)
      if (pin === null) { if ((await api.deleteProfile(id).catch(() => null))?.ok) app.profiles.splice(idx, 1); return }
      const q = pin || undefined
      if (chosen.length) await api.familySet(id, 'parents', chosen.join(','), q)
      await api.familySet(id, 'child', 'true', q)
    }
    await loadAccounts()
    name = ''; go('list'); toast(tf('{0} added', n), 3000)
  }
  const isAdultMe = () => myRole === 'adult'
</script>

<div class="accsub" style="display:contents">
{#if mode === 'list'}
  <div class="sub">Accounts</div>
  <div class="role">{myRole === 'child' ? tr('Child') : myRole === 'guest' ? tr('Guest') : iAmAdmin ? tr('Adult, PC admin') : tr('Adult')} <span>{myRole === 'child' ? tr('A parent manages this profile.') : tr('Adults have their own PIN, library, trophies, Wrapped and settings. No other adult can see them.')}</span></div>
  {#each adults() as p (p.id)}
    {#if p.id === acct.admin}
      <Row who={{ id: p.id, name: p.name }} label={raw(p.name)} desc="PC admin: Obsydyn settings, updates and extras. No access to other adults' data." value={tr('PC admin')} />
    {:else if iAmAdmin}
      <Row who={{ id: p.id, name: p.name }} label={raw(p.name)} desc="Adult" kind="button" value={tr('Make PC admin')} onclick={() => makeAdmin(p.id!)} />
    {:else}
      <Row who={{ id: p.id, name: p.name }} label={raw(p.name)} desc="Adult" value={tr('Adult')} />
    {/if}
  {/each}
  {#each children() as p (p.id)}
    {#if canManage(p.id!)}
      <Row who={{ id: p.id, name: p.name }} label={raw(p.name)} desc={tr('Child') + ' · ' + parentNames(p.id!)} kind="button" value={tr('Parents')} onclick={() => openParents(p.id!)} />
    {:else}
      <Row who={{ id: p.id, name: p.name }} label={raw(p.name)} desc={tr('Child') + ' · ' + parentNames(p.id!)} value={tr('Child')} />
    {/if}
  {/each}
  <PinHint ids={children().flatMap(c => parentsOf(c.id!))} />
  {#if myRole === 'adult'}
    <Row label="Add an adult" desc="Another adult with their own PIN, library, trophies and Wrapped." kind="button" value={tr('Add')} onclick={() => openAdd('adult')} />
    <Row label="Add a child" desc="Choose one or more parents. You can change them later." kind="button" value={tr('Add')} onclick={() => openAdd('child')} />
  {/if}
{:else if mode === 'add'}
  <div class="sub">{adding === 'child' ? tr('Add a child') : tr('Add an adult')}</div>
  <div class="field lg-field"><TextCaret value={name} placeholder={tr('Name')} /></div>
  {#if adding === 'child' && adults().length > 1}
    <div class="sub">{tr('Parents')}</div>
    <ParentPick {chosen} onpick={(ids) => (chosen = ids)} />
  {/if}
  <div class="acts">
    <button class="lg-pill lg-float pri" data-f data-default onclick={add}><Icon name="check" size={22} />{tr('Add')}</button>
    <button class="lg-pill lg-float" data-f onclick={() => go('list')}>{tr('Cancel')}</button>
  </div>
  <Keys bind:value={name} onenter={add} max={16} />
{:else}
  <div class="sub">{tf('Parents of {0}', nameOf(kid ?? 0))}</div>
  <ParentPick {chosen} child={kid} onpick={(ids) => (chosen = ids)} />
  <Row label="Grown up" desc="Makes this profile an adult with its own private data. Needs a parent PIN." kind="button" value={tr('Make adult')} onclick={() => kid !== null && makeAdult(kid)} />
  <div class="note">Choose as many parents as you like. Each of them decides with their own PIN. Without a parent the PC admin manages this child.</div>
  <div class="acts">
    <button class="lg-pill lg-float pri" data-f data-default onclick={saveParents}><Icon name="check" size={22} />{tr('Save')}</button>
    <button class="lg-pill lg-float" data-f onclick={() => go('list')}>{tr('Cancel')}</button>
  </div>
{/if}
</div>

<style>
  .role { margin: 0 6px 14px; font-weight: 650; color: var(--lg-text, #fff); }
  .role span { font-weight: 400; color: var(--dim); margin-left: 8px; }
  .sub { font-size: 0.9375rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--dim); margin: 40px 6px 14px; }
  .note { color: var(--dim); font-size: 0.9375rem; margin: 6px 4px 12px; max-width: 60ch; }
  .acts { display: flex; gap: 14px; margin-top: 10px; flex-wrap: wrap; }
  .field { height: 76px; min-height: 0; border-radius: 38px; padding: 0 30px; font-size: 1.75rem; font-weight: 600; margin: 8px 0; }
</style>
