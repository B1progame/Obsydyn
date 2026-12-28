<script lang="ts">
  // Mods of one game: a library of mods that are switched on and off without reinstalling, profiles that switch a
  // whole set at once, and finding mods (Modrinth live, other sites through their own search page).
  // Obsydyn adds no mods to games with anti-cheat or online play, and never touches cracked copies.
  import Row from './Row.svelte'
  import Icon from './Icon.svelte'
  import AskText from './AskText.svelte'
  import { toast } from './state.svelte'
  import { tr, tf, raw } from './lang.svelte'
  import { api } from './api'
  import type { ModsView, ModItem, ModFound } from './w3atypes'
  let { g }: { g: { id: string; title: string } } = $props()

  let v = $state<ModsView | null>(null)
  let busy = $state(false)
  let ask = $state<'link' | 'profile' | 'search' | null>(null)
  let found = $state<ModFound[] | null>(null)
  let armed = $state('')
  const names = $derived(Object.keys(v?.profiles ?? {}))
  const on = $derived(v?.mods.filter(m => m.enabled).length ?? 0)
  const locked = $derived(!!v?.refused || !!v?.running)

  $effect(() => { const id = g.id; v = null; found = null; api.modsState(id).then(x => { if (id === g.id) v = x }).catch(e => toast(String(e))) })

  async function run(f: () => Promise<ModsView>, ok = '') {
    if (busy) return
    busy = true
    try { v = await f(); if (ok) toast(ok) } catch (e) { toast(String(e)) }
    busy = false
  }
  const size = (b: number) => (b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b >= 1e6 ? Math.round(b / 1e6) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB')
  const from = (m: ModItem) => (m.source === 'modrinth' ? 'Modrinth' : m.source === 'thunderstore' ? 'Thunderstore' : 'File')
  async function pick(folder: boolean) {
    const p = await api.pickPath(folder, folder ? 'Choose the mod folder' : 'Choose the mod file (zip or jar)').catch(() => null)
    if (p) run(() => api.modsAdd(g.id, p), 'Mod added. It is off until you switch it on.')
  }
  async function search(q: string) { found = null; try { found = await api.modsSearch(q) } catch (e) { toast(String(e)); found = [] } }
  const enc = encodeURIComponent
  const SITES: [string, string][] = [['Nexus Mods', 'https://www.nexusmods.com/search?keyword='], ['Thunderstore', 'https://thunderstore.io/?q='], ['CurseForge', 'https://www.curseforge.com/search?search=']]
  const remove = (m: ModItem) => { if (armed !== m.id) { armed = m.id; setTimeout(() => (armed = ''), 3000); return } armed = ''; run(() => api.modsRemove(g.id, m.id), 'Mod removed') }
</script>

<div class="sub">Mods</div>
{#if !v}
  <div class="lead">Looking at the game's mods…</div>
{:else}
  {#if v.refused}<div class="lead bad">{raw(v.refused)}</div>
  {:else if v.running}<div class="lead bad">Close the game to change its mods.</div>
  {:else}<div class="lead">Mods are kept by Obsydyn and copied into the game only while they are on. Switching one off puts the game back as it was.</div>{/if}

  {#if names.length}
    <Row label="Profile" desc="Switch a whole set of mods at once" kind="cycle" value={v.active || ''} options={[...(v.active ? [] : [{ v: '', l: tr('None') }]), ...names.map(n => ({ v: n, l: raw(n) }))]} disabled={locked || busy} onchange={x => x && run(() => api.modsProfile(g.id, String(x), 'apply'), 'Profile switched')} />
  {/if}
  <div class="two">
    <button class="lg-pill" data-f type="button" disabled={locked || busy} onclick={() => (ask = 'profile')}><Icon name="plus" size={20} />Keep these as a profile</button>
    {#if v.active}<button class="lg-pill quiet" data-f type="button" disabled={busy} onclick={() => run(() => api.modsProfile(g.id, v!.active, 'delete'))}><Icon name="x" size={20} />{tf('Delete {0}', raw(v.active))}</button>{/if}
  </div>

  <div class="sub">{tf('{0} of {1} on', on, v.mods.length)}</div>
  {#each v.mods as m (m.id)}
    <div class="mod lg-inset">
      <span class="mt"><b>{raw(m.name)}</b><small>{raw([m.version, from(m), size(m.size)].filter(Boolean).join(' · '))}</small></span>
      <button class="lg-pill sm" class:onp={m.enabled} data-f type="button" role="switch" aria-checked={m.enabled} disabled={locked || busy} onclick={() => run(() => api.modsSet(g.id, m.id, !m.enabled))}>{m.enabled ? tr('On') : tr('Off')}</button>
      <button class="lg-pill sm quiet" class:warn={armed === m.id} data-f type="button" disabled={locked || busy} aria-label={tr('Remove')} onclick={() => remove(m)}><Icon name="x" size={20} />{armed === m.id ? tr('Confirm') : ''}</button>
    </div>
  {:else}
    <div class="lead">No mods yet. Add one below.</div>
  {/each}

  <div class="sub">Add a mod</div>
  <div class="two">
    <button class="lg-pill" data-f type="button" disabled={locked || busy} onclick={() => pick(false)}><Icon name="box" size={20} />From a file</button>
    <button class="lg-pill" data-f type="button" disabled={locked || busy} onclick={() => pick(true)}><Icon name="library" size={20} />From a folder</button>
    <button class="lg-pill" data-f type="button" disabled={locked || busy} onclick={() => (ask = 'link')}><Icon name="external" size={20} />From a link</button>
    <button class="lg-pill" data-f type="button" disabled={busy} onclick={() => { ask = 'search' }}><Icon name="search" size={20} />Search Modrinth</button>
  </div>
  {#if found}
    {#each found as f (f.slug)}
      <div class="mod lg-inset">
        <span class="mt"><b>{raw(f.title)}</b><small>{raw(f.text)}</small></span>
        <button class="lg-pill sm" data-f type="button" disabled={locked || busy} onclick={() => run(() => api.modsAdd(g.id, f.url), 'Mod added. It is off until you switch it on.')}><Icon name="download" size={20} />Add</button>
      </div>
    {:else}<div class="lead">Nothing found.</div>{/each}
  {/if}
  <div class="lead">Other sites need their own page to download from. Their search opens in your browser; add the file here afterwards.</div>
  <div class="two">
    {#each SITES as s}<button class="lg-pill quiet" data-f type="button" onclick={() => api.openUrl(s[1] + enc(g.title)).catch(e => toast(String(e)))}><Icon name="external" size={20} />{raw(s[0])}</button>{/each}
  </div>
{/if}

{#if ask === 'link'}<AskText title="Link to a mod" desc="A page on Modrinth or Thunderstore. Obsydyn downloads it from there." placeholder="https://modrinth.com/mod/..." onsave={x => run(() => api.modsAdd(g.id, x.trim()), 'Mod added. It is off until you switch it on.')} onclose={() => (ask = null)} />{/if}
{#if ask === 'profile'}<AskText title="Name of the profile" desc="It keeps the mods that are on right now." placeholder="For example Co-op" onsave={x => run(() => api.modsProfile(g.id, x.trim(), 'save'), 'Profile saved')} onclose={() => (ask = null)} />{/if}
{#if ask === 'search'}<AskText title="Search Modrinth" desc="Mods on Modrinth by name." value={g.title} onsave={x => search(x)} onclose={() => (ask = null)} />{/if}

<style>
  .sub { display: flex; align-items: center; gap: 14px; font-size: 0.9375rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--faint); margin: 18px 4px 2px; }
  .lead { font-size: 1.0625rem; color: var(--dim); padding: 4px 8px 8px; line-height: 1.4; }
  .lead.bad { color: #ffcf8a; }
  .mod { display: flex; align-items: center; gap: 12px; padding: 12px 18px 12px 28px; border-radius: 26px; }
  .mt { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
  .mt b { font-size: 1.1875rem; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .mt small { font-size: 1rem; color: var(--dim); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .mod .lg-pill { height: 48px; padding: 0 20px; display: inline-flex; align-items: center; gap: 8px; }
  .onp { background: linear-gradient(180deg, color-mix(in srgb, var(--ac) 46%, rgba(255, 255, 255, 0.2)), color-mix(in srgb, var(--ac) 24%, rgba(20, 24, 50, 0.6))); }
  .warn { color: #ffb3b3; }
  .two { display: flex; flex-wrap: wrap; gap: 12px; padding: 4px 8px 8px; }
  .two .lg-pill { height: 52px; padding: 0 24px; display: inline-flex; align-items: center; gap: 8px; }
</style>
