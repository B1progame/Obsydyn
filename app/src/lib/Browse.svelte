<script lang="ts">
  // Drives, cards and folders as a list: A opens, B goes one level up, and leaves from the drive list.
  import { onDestroy, tick } from 'svelte'
  import Icon from './Icon.svelte'
  import { api, type Folder, type Place } from './api'
  import { br } from './picker.svelte'
  import { tr } from './lang.svelte'
  import { backHandlers, focusEl, focusFirst } from './nav'
  import { closeOv, toast } from './state.svelte'

  let places = $state<Place[]>([])
  let cur = $state<Folder | null>(null)
  let hidden = $state(false)
  let box: HTMLElement | undefined = $state()
  const done = br.done

  function finish(p: string | null) { br.done = null; done?.(p); closeOv('browse') }
  onDestroy(() => { if (br.done === done) br.done = null; done?.(null) })

  /** `from`: the folder just left, which gets the focus again. */
  async function focus(from?: string) {
    await tick()
    const el = from ? [...(box?.querySelectorAll<HTMLElement>('[data-p]') ?? [])].find(e => e.dataset.p === from) : undefined
    if (el) focusEl(el); else focusFirst()
  }
  async function drives(from?: string) {
    places = await api.driveList().catch(() => [])
    cur = null
    focus(from)
  }
  async function open(path: string, from?: string) {
    try { cur = await api.browse(path, !br.folder, hidden) } catch (e) { toast(tr(String(e))); return }
    focus(from)
  }
  // a drive's own root and a home folder lead back to the list, not up the disk
  function up() {
    if (!cur) return finish(null)
    const here = cur.path
    if (!cur.parent || places.some(p => p.path === here)) drives(here)
    else open(cur.parent, here)
  }
  async function system() { const p = await api.pickPath(br.folder, br.title).catch(() => null); if (p) finish(p) }
  function toggleHidden() { hidden = !hidden; if (cur) open(cur.path) }

  $effect(() => { backHandlers.browse = up; return () => { delete backHandlers.browse } })
  drives()
</script>

<div class="br" data-ov>
  <div class="panel glass" bind:this={box}>
    <header>
      <span class="lg-orb"><Icon name="folder" size={30} sw={1.5} /></span>
      <div class="ttl"><div class="lg-title">{tr(br.title)}</div><div class="lg-sub">{cur ? cur.path : tr('Drives and cards')}</div></div>
    </header>
    <div class="list scroll">
      {#if !cur}
        {#each places as p (p.path)}
          <button class="item lg-inset" data-f data-p={p.path} onclick={() => open(p.path)}>
            <Icon name={p.kind === 'home' ? 'home' : 'drive'} size={26} />
            <span class="n">{p.kind === 'home' ? tr('Home folder') : p.name}</span><span class="sub">{p.path}</span>
          </button>
        {/each}
      {:else}
        {#each cur.entries as e (e.path)}
          <button class="item lg-inset" data-f data-p={e.path} onclick={() => (e.dir ? open(e.path) : finish(e.path))}>
            <Icon name={e.dir ? 'folder' : 'box'} size={26} /><span class="n">{e.name}</span>
          </button>
        {:else}
          <div class="none">{tr(br.folder ? 'No folders in here.' : 'No folders or programs in here.')}</div>
        {/each}
      {/if}
    </div>
    <div class="acts">
      {#if cur && br.folder}<button class="lg-pill pri sm" data-f onclick={() => cur && finish(cur.path)}><Icon name="check" size={22} />{tr('Choose this folder')}</button>{/if}
      {#if cur}<button class="lg-pill sm" data-f onclick={up}><Icon name="up" size={22} />{tr('Up')}</button>{/if}
      <span class="sp"></span>
      <button class="lg-pill sm quiet" data-f onclick={toggleHidden}>{tr(hidden ? 'Hide hidden files' : 'Show hidden files')}</button>
      <button class="lg-pill sm quiet" data-f onclick={system}>{tr('System file window')}</button>
      <button class="lg-pill sm" data-f onclick={() => finish(null)}>{tr('Cancel')}</button>
    </div>
  </div>
</div>

<style>
  .br { position: absolute; inset: 0; z-index: 80; background: var(--lg-dim-bg); backdrop-filter: var(--lg-sheet-blur); display: grid; place-items: center; }
  .panel { width: 1180px; max-width: calc(1920px - 64px); box-sizing: border-box; height: 920px; max-height: calc(1080px - 64px); border-radius: 44px; padding: 40px 44px; display: flex; flex-direction: column; gap: 18px; }
  header { display: flex; align-items: center; gap: 22px; padding-bottom: 22px; border-bottom: 1px solid rgba(255, 255, 255, 0.09); }
  .ttl { display: flex; flex-direction: column; gap: 6px; min-width: 0; word-break: break-all; }
  .list { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 8px; padding: 6px; }
  .item { display: flex; flex: none; align-items: center; gap: 18px; padding: 14px 24px; border: 0; color: var(--ink); font: inherit; font-size: 1.25rem; text-align: left; }
  .n { flex: 1; min-width: 0; word-break: break-all; }
  .sub, .none { color: var(--dim); font-size: 1.0625rem; }
  .item:focus .sub { color: inherit; opacity: 0.7; }
  .none { padding: 30px; }
  .acts { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding-top: 20px; border-top: 1px solid rgba(255, 255, 255, 0.09); }
  .sp { flex: 1; }
</style>
