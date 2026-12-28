<script lang="ts">
  // "Button style for your games": every installed game checked against Obsydyn's database, in four groups.
  // Each game can have its own style here (the same choice as on its game page). Restore all undoes every
  // automatic settings change from the backups.
  import { onMount } from 'svelte'
  import Icon from './Icon.svelte'
  import Row from './Row.svelte'
  import { closeOv, gs, gbool, setG, toast } from './state.svelte'
  import { backHandlers } from './nav'
  import { api, type ButtonRow } from './api'
  import { tr, tf } from './lang.svelte'

  let rows = $state<ButtonRow[]>([])
  let busy = $state(true)
  async function load(refresh: boolean) {
    busy = true
    try { rows = await api.buttonsOverview(refresh) } catch (e) { toast(String(e)) }
    busy = false
  }
  onMount(() => { load(false); let off = () => {}; api.onButtonsChecked(() => load(false)).then(f => { off = f }); return () => off() })
  $effect(() => { backHandlers.buttons = () => closeOv('buttons'); return () => { delete backHandlers.buttons } })

  // one state per game: what covers its buttons
  const GROUPS = [
    { id: 'set', title: 'Set automatically', sub: 'Obsydyn sets the style before the game starts, and can put everything back.' },
    { id: 'ps', title: 'Shows PlayStation buttons by itself', sub: 'These follow the controller you hold. Nothing to do.' },
    { id: 'steam', title: 'Follows the controller through Steam Input', sub: 'Turn on PlayStation controller support in Steam, and these show its buttons.' },
    { id: 'likely', title: 'Probably follows the controller', sub: 'Their files show an input library that tells controllers apart. Not confirmed.' },
    { id: 'hint', title: 'Has its own option', sub: 'The game has a setting for it. The helper card covers it until you set it.' },
    { id: 'helper', title: 'Helper card only', sub: 'These draw Xbox buttons. A card shows which button is which, and the live overlay when it is on.' },
  ]
  const by = (g: string) => rows.filter(r => r.state === g)
  const OPTS = [{ v: 'default', l: 'As in Settings' }, { v: 'auto', l: 'Automatic' }, { v: 'xbox', l: 'Xbox' }, { v: 'playstation', l: 'PlayStation' }, { v: 'nintendo', l: 'Nintendo' }]
  const own = (id: string) => gs('buttons:' + id, 'default') || 'default'
  // what covers a game: set for it, it picks itself, the helper card (when its prompts are known), the live overlay (when it is on)
  const LAYOUTS: Record<string, string> = { xbox: 'Xbox', switch: 'Nintendo Switch', n64: 'Nintendo 64', gc: 'GameCube' }
  const covers = (r: ButtonRow) => [
    r.state === 'set' ? tr('Set automatically') : r.state === 'ps' ? tr('The game picks itself') : r.state === 'steam' ? tr('Steam Input') : r.state === 'likely' ? tr('Probably follows the controller') : '',
    r.helper ? tr('Helper card') + ' (' + tr(LAYOUTS[r.helper] ?? r.helper) + ')' : '',
    gbool('prompt_overlay', false) ? tr('Live overlay') : '',
  ].filter(Boolean).join(', ')
  // the sentence for an input library carries its name, so it is rebuilt from a template
  const stateText = (r: ButtonRow) => { const m = /^It uses (.+), which tells controllers apart, so it very likely/.exec(r.state_text); return m ? tf('It uses {0}, which tells controllers apart, so it very likely shows the buttons of the controller you hold. This is not confirmed.', m[1]) : tr(r.state_text) }
  const desc = (r: ButtonRow) => [covers(r) ? tr('Covered by:') + ' ' + covers(r) : '', stateText(r), r.group === 'auto' ? tr(r.method) : '', r.hint && (r.state === 'hint' || r.state === 'helper') ? tr(r.hint) : '', r.detect?.libs?.length ? r.detect.libs.join(', ') : '', r.engine ? r.engine : '', r.mod_hint ? tr('A community mod changes the buttons:') + ' ' + r.mod_hint.name : ''].filter(Boolean).join(' · ')
  const open = (u: string) => api.openUrl(u).catch(e => toast(String(e)))

  let restoring = $state(false)
  async function restoreAll() {
    restoring = true
    try {
      const r = await api.buttonsRestoreAll()
      toast(r.failed.length ? tf('{0} restored, {1} could not be', r.restored, r.failed.length) : r.restored ? tf('{0} settings files are back as they were', r.restored) : 'Nothing was changed, so there is nothing to restore')
    } catch (e) { toast(String(e)) }
    restoring = false
  }
  const count = $derived(rows.length)
  // long groups show their first games; the rest opens on one press
  let wide = $state<Record<string, boolean>>({})
  let more = $state(false)
  let shut = $state<Record<string, boolean>>({})
  const SHORT: Record<string, string> = { set: 'Sets the style before the game starts', ps: 'Follows your controller by itself', steam: 'Follows your controller through Steam Input', likely: 'Probably follows your controller', hint: 'Has its own button option', helper: 'A card shows which button is which' }
  const summary = $derived(GROUPS.filter(g => by(g.id).length).map(g => by(g.id).length + ' ' + tr(g.title)).join(' · '))
  const SHOW = 5
</script>

<div class="bo" data-ov>
  <header>
    <div>
      <div class="h1">Button style for your games</div>
      <div class="sub">{busy ? tr('Checking your games') : tf('{0} games checked against Obsydyn\'s database', count)}</div>
    </div>
    <div class="two">
      <button class="btn" data-f data-default onclick={() => load(true)} disabled={busy}><Icon name="refresh" size={22} />Check again</button>
      <button class="btn" data-f onclick={restoreAll} disabled={restoring}><Icon name="refresh" size={22} />Restore all</button>
    </div>
  </header>

  <div class="acts">
    <div class="rws">
    <Row label="Show which buttons to press" desc={more ? "When a game's buttons do not match your controller, a calm card tells you which is which a few seconds after it starts. You can show it again from the control center." : 'A calm card when the buttons differ'} kind="toggle" on={gbool('buttons_helper', true)} onchange={v => setG('buttons_helper', String(v))} />
    <Row label="Set button style automatically for all games" desc={more ? 'Only where a game has a safe setting for it. Games with anti-cheat or online play are never touched.' : 'Only where it is safe'} kind="toggle" on={gbool('buttons_auto', true)} onchange={v => setG('buttons_auto', String(v))} />
    <Row label="More details" desc="Longer explanations for every setting and game here" kind="toggle" on={more} onchange={v => (more = !!v)} />
    </div>
  </div>
  {#if !busy && rows.length}<div class="summ">{summary}</div>{/if}

  <div class="list">
    {#each GROUPS as gr (gr.id)}
      {#if by(gr.id).length}
        <button class="gh" data-f onclick={() => (shut[gr.id] = !shut[gr.id])} aria-expanded={!shut[gr.id]}><Icon name={shut[gr.id] ? 'right' : 'down'} size={22} /><span>{tr(gr.title)}</span><i>{by(gr.id).length}</i></button>
        {#if !shut[gr.id]}
        {#if more}<div class="gs">{tr(gr.sub)}</div>{/if}
        {#each by(gr.id).slice(0, wide[gr.id] ? 999 : SHOW) as r (r.id)}
          <Row label={r.title} desc={more ? desc(r) : tr(SHORT[gr.id])} kind="cycle" value={own(r.id)} options={OPTS} onchange={v => setG('buttons:' + r.id, String(v) === 'default' ? '' : String(v))} />
          {#if r.mod_hint}<Row label="Open the mod page" desc={r.mod_hint.name + '. Obsydyn never downloads or installs mods.'} kind="button" value="Open" onclick={() => open(r.mod_hint!.url)} />{/if}
          {#if (gr.id === 'steam' || gr.id === 'likely') && r.steam_app}<Row label="Steam controller settings" desc={r.title} kind="button" value="Open" onclick={() => open('steam://controllerconfig/' + r.steam_app)} />{/if}
        {/each}
        {/if}
        {#if !shut[gr.id] && by(gr.id).length > SHOW}<Row label={wide[gr.id] ? 'Show fewer' : tf('Show all {0} games', by(gr.id).length)} kind="button" value={wide[gr.id] ? 'Fewer' : 'All'} onclick={() => (wide[gr.id] = !wide[gr.id])} />{/if}
      {/if}
    {/each}
    {#if !busy && !rows.length}<div class="gs">No installed games yet. Scan for games first.</div>{/if}
  </div>

  <div class="gs">{tr('Part of this list comes from PCGamingWiki (pcgamingwiki.com), licensed CC BY-NC-SA.')}</div>
  <div class="foot"><button class="btn" data-f onclick={() => closeOv('buttons')}><Icon name="check" size={22} />Done</button></div>
</div>

<style>
  .bo { position: absolute; inset: 0; z-index: 95; background: radial-gradient(90% 80% at 32% 45%, #18204a 0%, #0a0d1f 55%, #05060d 100%); display: flex; flex-direction: column; padding: 64px 96px 48px; gap: 16px; animation: in 0.4s var(--ease); }
  @keyframes in { from { opacity: 0; transform: scale(1.02); } }
  .h1 { font-size: 3.25rem; }
  .sub { color: var(--dim); font-size: 1.125rem; margin-top: 8px; }
  header { display: flex; align-items: flex-start; justify-content: space-between; gap: 30px; }
  .acts { display: block; }
  .rws { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .two { display: flex; gap: 12px; }
  .two .btn { height: 60px; padding: 0 28px; font-size: 1.125rem; }
  .summ { color: var(--dim); font-size: 1.125rem; padding-left: 6px; }
  .gh { display: flex; align-items: center; gap: 12px; margin-top: 14px; padding: 6px 12px; border-radius: 20px; font-size: 0.9375rem; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--dim); text-align: left; }
  .gh i { font-style: normal; margin-left: 4px; }
  .gh:focus { color: var(--ink); }
  .list { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; padding: 0 30px 40px 38px; margin: 0 -18px 0 -38px; scroll-padding: 120px 0; }
  /* a column that scrolls must not squeeze its rows: long descriptions would be cut at the top and bottom */
  .list > :global(*) { flex-shrink: 0; }
  .gs { color: var(--dim); font-size: 1.0625rem; padding-left: 6px; margin-bottom: 4px; }
  .foot { display: flex; gap: 20px; }
</style>
