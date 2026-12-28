<script lang="ts">
  // The game page's "Button style": which buttons this game should show, what Obsydyn will do about it
  // for this game, and (last resort, only when asked) changing the game's files with a one-click restore.
  import Row from './Row.svelte'
  import Entry from './Entry.svelte'
  import Icon from './Icon.svelte'
  import { glyphSvg } from './glyphs'
  import { app, gs, gbool, setG, toast, showHelper } from './state.svelte'
  import { api, type ButtonInfo, type HelperCard } from './api'
  import { tr, tf } from './lang.svelte'
  import { backHandlers } from './nav'
  let { id }: { id: string } = $props()

  const NAMES: Record<string, string> = { xbox: 'Xbox', playstation: 'PlayStation', nintendo: 'Nintendo' }
  let info = $state<ButtonInfo | null>(null)
  const mine = $derived(gs('buttons:' + id, 'default'))
  async function load() { const g = id; const v = await api.buttonInfo(g).catch(() => null); if (g === id) info = v }
  $effect(() => { id; info = null; load() })
  // a game that only draws Xbox buttons: what Obsydyn can still do for it
  const xboxOnly = $derived(info?.action === 'none')
  let card = $state<HelperCard | null>(null)
  $effect(() => {
    const g = id
    card = null
    if (!xboxOnly) return
    api.buttonHelper(g, null).then(c => { if (g === id) card = c }).catch(() => {})
  })
  const preview = $derived((card?.rows ?? []).filter(r => r.pad).slice(0, 4))
  const sym = (x: { set: string; id: string }) => glyphSvg(x.set, x.id, 30)
  // the live overlay, per game: '' follows the switch in Settings
  const ovOwn = $derived(gs('prompt_overlay:' + id, '') || 'default')
  // the live overlay needs the picture of the game: Windows only
  const live = $derived(app.platform !== 'linux')
  const ovOn = $derived(app.platform !== 'linux' && (ovOwn === 'on' || (ovOwn === 'default' && gbool('prompt_overlay', false))))
  const setOv = (v: string) => setG('prompt_overlay:' + id, v === 'default' ? '' : v)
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

<Row label="Button style" desc="Which buttons this game shows and uses. Automatic follows the controller you hold." kind="cycle" value={mine}
  options={[{ v: 'default', l: 'As in Settings' }, { v: 'auto', l: 'Automatic' }, { v: 'xbox', l: 'Xbox' }, { v: 'playstation', l: 'PlayStation' }, { v: 'nintendo', l: 'Nintendo' }]} onchange={v => choose(String(v))} />
{#if info}
  <div class="say" class:ok={info.action === 'auto' || info.action === 'config-key' || info.action === 'env'} class:xo={xboxOnly}>
    <span class="tile" aria-hidden="true">
      <svg viewBox="0 0 48 48" width="42" height="42">
        <g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="24" cy="8.5" r="7" /><circle cx="24" cy="39.5" r="7" /><circle cx="8.5" cy="24" r="7" /><circle cx="39.5" cy="24" r="7" />
          {#if (xboxOnly ? 'xbox' : info.style) === 'playstation'}
            <path d="M24 4.8 27.4 10.6H20.6Z" /><path d="M21 36.5l6 6M27 36.5l-6 6" /><rect x="5" y="20.5" width="7" height="7" /><circle cx="39.5" cy="24" r="3.4" />
          {/if}
        </g>
        {#if (xboxOnly ? 'xbox' : info.style) !== 'playstation'}
          {@const set = (xboxOnly ? 'xbox' : info.style) === 'nintendo' ? ['X', 'B', 'Y', 'A'] : ['Y', 'A', 'X', 'B']}
          <g fill="currentColor" font-family="system-ui, 'Segoe UI', sans-serif" font-size="9.5" font-weight="700" text-anchor="middle">
            <text x="24" y="11.8">{set[0]}</text><text x="24" y="42.8">{set[1]}</text><text x="8.5" y="27.3">{set[2]}</text><text x="39.5" y="27.3">{set[3]}</text>
          </g>
        {/if}
      </svg>
    </span>
    <div class="tx"><div class="s">{xboxOnly ? tr('This game only draws Xbox buttons.') : tr(info.sentence)}</div>
      {#if info.detail && !xboxOnly}<div class="d">{tr(info.detail)}</div>{/if}
      <div class="d">{info.chosen === 'auto' ? tf('Automatic: {0} buttons, from the controller Obsydyn sees.', NAMES[info.pad] ?? 'Xbox') : tf('Using {0} buttons.', NAMES[info.style] ?? 'Xbox')}</div>
      {#if info.state_text}<div class="d">{info.detected?.length ? tr(info.state_text).replace(/[.。]$/, '') + ' · ' + info.detected.join(', ') : tr(info.state_text)}</div>{/if}
    </div>
  </div>
  {#if xboxOnly}
    <div class="can">
      <div class="k">{tr('What Obsydyn can do for it')}</div>
      <div class="opt">
        <div class="ot"><div class="ol">{tr('Show which button is which')}</div>
          <div class="od">{tr('A small card with the game\'s Xbox buttons next to the buttons of your controller.')}</div>
          {#if preview.length}
            <div class="pv" aria-label={tr('Preview of the mapping')}>
              {#each preview as r (r.game.id)}
                <span class="pr"><span class="sy">{@html sym(r.game)}</span><span class="eq">=</span><span class="sy">{@html sym(r.pad!)}</span><span class="pn">{tr(r.pad!.label)}</span></span>
              {/each}
            </div>
          {/if}
        </div>
        <button class="lg-pill" data-f onclick={() => showHelper(id)}><Icon name="eye" size={22} />{tr('Show')}</button>
      </div>
      {#if live}
      <div class="opt">
        <div class="ot"><div class="ol">{tr('Live button overlay')}<em>{tr('Experimental')}</em></div>
          <div class="od">{tr('Draws your controller\'s buttons over the game\'s own prompts while you play. Nothing in the game is changed.')}</div>
        </div>
        <button class="lg-pill" class:pri={!ovOn} data-f onclick={() => setOv(ovOn ? 'off' : 'on')}>{ovOn ? tr('On for this game') : tr('Turn on')}</button>
      </div>
      {/if}
      {#if info.mod_hint}
        <div class="opt">
          <div class="ot"><div class="ol">{tr('A community mod changes the buttons:') + ' ' + info.mod_hint.name}</div>
            <div class="od">{tr('Obsydyn never downloads or installs mods. Check the mod\'s own page first.')}</div></div>
          <button class="lg-pill" data-f onclick={() => api.openUrl(info!.mod_hint!.url).catch(e => toast(String(e)))}><Icon name="external" size={22} />{tr('Open page')}</button>
        </div>
      {/if}
    </div>
  {:else}
    <Row label="Buttons in this game" desc="Which button of your controller each prompt in the game means" kind="button" value="Show" onclick={() => showHelper(id)} />
  {/if}
  {#if info.mod_hint && !xboxOnly}<Row label={tr('A community mod changes the buttons:') + ' ' + info.mod_hint.name} desc="Obsydyn never downloads or installs mods. Check the mod's own page first." kind="button" value="Open page" onclick={() => api.openUrl(info!.mod_hint!.url).catch(e => toast(String(e)))} />{/if}
  {#if info.patch.applied}
    <Row label="Restore the game's original files" desc="You changed this game's files from here. This puts every file back." kind="button" value="Restore" onclick={restore} />
  {/if}
  {#if live && (!xboxOnly || ovOn)}<div class="sub">{tr('Button overlay for this game')}</div>{/if}
  {#if live && !xboxOnly}<Row label={tr('Live button overlay')} desc={tr('Experimental. Draws your controller\'s buttons over the game\'s own button prompts. Use borderless or windowed mode.')} kind="cycle" value={ovOwn}
    options={[{ v: 'default', l: tr('As in Settings') }, { v: 'on', l: tr('On') }, { v: 'off', l: tr('Off') }]} onchange={v => setOv(String(v))} />{/if}
  {#if ovOn}<Row label={tr('How it picks the symbol')} desc={tr('By label: the letter the game shows is the button with that letter on its own controller. By position: the letter means the Xbox place, whatever controller it is drawn for.')} kind="cycle" value={gs('prompt_map:' + id, '') || 'label'}
    options={[{ v: 'label', l: tr('By label') }, { v: 'position', l: tr('By position') }]} onchange={v => setG('prompt_map:' + id, String(v))} />
  <Row label={tr('Grey and white badges are')} desc={tr('What the game\'s plain badges mean: Xbox buttons or Nintendo buttons. Automatic assumes Xbox.')} kind="cycle" value={gs('prompt_family:' + id, '') || 'auto'}
    options={[{ v: 'auto', l: tr('Automatic') }, { v: 'xbox', l: 'Xbox' }, { v: 'nintendo', l: 'Nintendo' }]} onchange={v => setG('prompt_family:' + id, String(v))} />{/if}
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
  .say { display: flex; gap: 20px; align-items: flex-start; padding: 20px 26px; border-radius: 26px; border: 1px solid var(--line); color: var(--dim); }
  .say.ok, .say.xo { color: var(--ink); }
  .tile { flex: none; width: 64px; height: 64px; border-radius: 20px; display: grid; place-items: center; background: rgba(255, 255, 255, 0.09); border: 1px solid var(--line); color: var(--ink); }
  .tile svg { display: block; }
  .tx { min-width: 0; padding-top: 2px; }
  .s { font-size: 1.25rem; font-weight: 650; color: var(--ink); line-height: 1.3; }
  .d { font-size: 1rem; color: var(--dim); margin-top: 6px; line-height: 1.4; }
  .can { display: flex; flex-direction: column; gap: 10px; }
  .k { font-size: 0.85rem; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; color: var(--dim); padding: 6px 6px 0; }
  .opt { display: flex; align-items: center; gap: 24px; padding: 18px 20px 18px 26px; border-radius: 26px; border: 1px solid var(--line); background: rgba(255, 255, 255, 0.04); }
  .ot { flex: 1; min-width: 0; }
  .ol { font-size: 1.125rem; font-weight: 650; color: var(--ink); display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
  .ol em { font-style: normal; font-size: 0.8125rem; font-weight: 650; letter-spacing: 0.06em; text-transform: uppercase; color: var(--ink); padding: 3px 10px; border-radius: 999px; background: rgba(255, 255, 255, 0.12); }
  .od { font-size: 1rem; color: var(--dim); margin-top: 4px; line-height: 1.4; }
  .opt :global(.lg-pill) { flex: none; }
  .pv { display: flex; flex-wrap: wrap; gap: 8px 22px; margin-top: 14px; }
  .pr { display: inline-flex; align-items: center; gap: 10px; }
  .sy { display: grid; place-items: center; }
  .sy :global(svg) { display: block; }
  .eq { color: var(--dim); font-size: 1.125rem; }
  .pn { font-size: 1.0625rem; font-weight: 600; color: var(--ink); }
  .ov { position: absolute; inset: 0; z-index: 70; background: var(--lg-dim-bg); backdrop-filter: var(--lg-sheet-blur); display: grid; place-items: center; }
  .panel { width: 1100px; border-radius: 44px; padding: 40px 44px; display: flex; flex-direction: column; gap: 16px; }
  .warn { font-size: 1.125rem; font-weight: 650; color: #ff8d8d; }
  .acts { display: flex; gap: 16px; margin-top: 8px; }
</style>
