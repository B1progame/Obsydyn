<script lang="ts">
  // The game page's "Button style": which buttons this game should show, what Obsydyn will do about it
  // for this game, and (last resort, only when asked) changing the game's files with a one-click restore.
  import Row from './Row.svelte'
  import Entry from './Entry.svelte'
  import { gs, setG, toast, showHelper } from './state.svelte'
  import { api, type ButtonInfo } from './api'
  import { tr } from './lang.svelte'
  import { backHandlers } from './nav'
  let { id }: { id: string } = $props()

  const NAMES: Record<string, string> = { xbox: 'Xbox', playstation: 'PlayStation', nintendo: 'Nintendo' }
  let info = $state<ButtonInfo | null>(null)
  const mine = $derived(gs('buttons:' + id, 'default'))
  async function load() { const g = id; const v = await api.buttonInfo(g).catch(() => null); if (g === id) info = v }
  $effect(() => { id; info = null; load() })
  async function choose(v: string) { await setG('buttons:' + id, v === 'default' ? '' : v); load() }

  // the last resort
  let asking = $state(false)
  let source = $state('')
  let target = $state('')
  let typing = $state(false)
  $effect(() => {
    if (!asking) return
    backHandlers._buttons = () => { if (typing) typing = false; else asking = false }
    return () => { delete backHandlers._buttons }
  })
  async function pick() { const p = await api.pickPath(false, 'File to put in the game').catch(() => null); if (p) source = p }
  async function apply() {
    try { await api.buttonPatchApply(id, source || null, target || null, true); toast('Done. You can restore the original files here.'); asking = false; source = ''; target = '' }
    catch (e) { toast(String(e)) }
    load()
  }
  async function restore() { try { await api.buttonPatchRestore(id); toast('The original files are back') } catch (e) { toast(String(e)) } load() }
</script>

<div class="sub">Button style</div>
<Row label="Button style" desc="Which buttons this game shows and uses. Automatic follows the controller you hold." kind="cycle" value={mine}
  options={[{ v: 'default', l: 'As in Settings' }, { v: 'auto', l: 'Automatic' }, { v: 'xbox', l: 'Xbox' }, { v: 'playstation', l: 'PlayStation' }, { v: 'nintendo', l: 'Nintendo' }]} onchange={v => choose(String(v))} />
{#if info}
  <div class="say" class:ok={info.action === 'auto' || info.action === 'config-key' || info.action === 'env'}>
    <svg viewBox="0 0 48 48" width="44" height="44" aria-hidden="true">
      <g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="24" cy="9" r="6.5" /><circle cx="24" cy="39" r="6.5" /><circle cx="9" cy="24" r="6.5" /><circle cx="39" cy="24" r="6.5" />
        {#if info.style === 'playstation'}
          <path d="M24 5.5 28 12.5H20Z" /><path d="M21 36l6 6M27 36l-6 6" /><rect x="5.5" y="20.5" width="7" height="7" /><circle cx="39" cy="24" r="3" />
        {:else if info.style === 'nintendo'}
          <path d="M21.5 8h5M24 5.5v5" /><path d="M21.5 38.8h5" /><path d="M6.5 24h5" /><path d="M36.5 24.2 38.3 26 41.5 22.5" />
        {:else}
          <path d="M21.5 6.5 24 10.5 26.5 6.5" /><path d="M21.5 36.5 26.5 41.5M26.5 36.5l-5 5" /><path d="M6.5 21.5 11.5 26.5M11.5 21.5l-5 5" /><circle cx="39" cy="24" r="3" />
        {/if}
      </g>
    </svg>
    <div class="tx"><div class="s">{tr(info.sentence)}</div>
      {#if info.detail}<div class="d">{tr(info.detail)}</div>{/if}
      <div class="d">{info.chosen === 'auto' ? tr('Automatic: ') + tr(NAMES[info.pad] ?? 'Xbox') + tr(' buttons, from the controller Obsydyn sees.') : tr('Using ') + tr(NAMES[info.style] ?? 'Xbox') + tr(' buttons.')}</div>
    </div>
  </div>
  <Row label="Buttons in this game" desc="Which button of your controller each prompt in the game means" kind="button" value="Show" onclick={() => showHelper(id)} />
  {#if info.mod_hint}<Row label={tr('A community mod changes the buttons:') + ' ' + info.mod_hint.name} desc="Obsydyn never downloads or installs mods. Check the mod's own page first." kind="button" value="Open page" onclick={() => api.openUrl(info!.mod_hint!.url).catch(e => toast(String(e)))} />{/if}
  {#if info.patch.applied}
    <Row label="Restore the game's original files" desc="You changed this game's files from here. This puts every file back." kind="button" value="Restore" onclick={restore} />
  {/if}
  <Row label="Change the game's files" desc={info.patch.allowed ? tr('Last resort, only if you want it.') + ' ' + tr(info.patch.warning) : tr('Not offered for this game.') + ' ' + tr(info.patch.reason)} kind="button" value="Open" disabled={!info.patch.allowed || info.patch.applied} onclick={() => (asking = true)} />
{/if}

{#if asking && info}
  <div class="ov" data-ov>
    <div class="panel glass">
      <div class="h2">Change the game's files</div>
      <div class="warn">{tr(info.patch.warning)}</div>
      <div class="lead">Only files you choose are used. Obsydyn copies the original away first, and one button puts it back. Nothing is downloaded.</div>
      {#if info.patch.listed}<Row label={info.patch.listed} desc="A change listed in Obsydyn's database for this game" kind="button" value="Apply" onclick={() => { source = ''; target = ''; apply() }} />{/if}
      <Row label="File to use" desc={source || 'None chosen'} kind="button" value="Choose" onclick={pick} />
      <Row label="Goes to" desc={target || 'A path inside the game folder, for example Data/Icons/pad.png'} kind="button" value="Type" onclick={() => (typing = true)} />
      <div class="acts">
        <button class="btn danger" data-f disabled={!source || !target} onclick={apply}>I understand, change the files</button>
        <button class="btn" data-f data-default onclick={() => (asking = false)}>Cancel</button>
      </div>
    </div>
  </div>
{/if}
{#if typing}<Entry title="Where in the game folder" hint="A path inside the game's folder, not a program." value={target} onsave={v => { target = v.trim(); typing = false }} />{/if}

<style>
  .say { display: flex; gap: 20px; align-items: center; padding: 18px 26px; border-radius: 26px; border: 1px solid var(--line); color: var(--faint); }
  .say.ok { color: var(--ink); }
  .say svg { flex: none; opacity: 0.8; }
  .s { font-size: 1.125rem; font-weight: 650; color: var(--ink); }
  .d { font-size: 0.9375rem; color: var(--faint); margin-top: 4px; }
  .ov { position: absolute; inset: 0; z-index: 70; background: rgba(4, 5, 9, 0.78); backdrop-filter: blur(24px); display: grid; place-items: center; }
  .panel { width: 1100px; border-radius: 44px; padding: 40px 44px; display: flex; flex-direction: column; gap: 16px; }
  .warn { font-size: 1.125rem; font-weight: 650; color: #ff8d8d; }
  .acts { display: flex; gap: 16px; margin-top: 8px; }
</style>
