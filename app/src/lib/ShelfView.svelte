<script lang="ts">
  // Own shelves: the list with everything to arrange them, one shelf's games, and putting games on or off.
  import Art from './Art.svelte'
  import Icon from './Icon.svelte'
  import AskText from './AskText.svelte'
  import RuleEditor from './RuleEditor.svelte'
  import { app, closeOv, showGame, toast } from './state.svelte'
  import { collections } from './playing.svelte'
  import { rules, saveRules, hidden } from './libmeta.svelte'
  import { backHandlers, focusFirst, setTab } from './nav'
  import { tr, tf, raw } from './lang.svelte'
  import { shelfUi, shelfKeys, shelfGames, lookOfShelf, meta, createShelf, renameShelf, removeShelf, moveShelf, showOnHome, setShelfLook, setOnShelf } from './shelves.svelte'
  import { COLORS, nameOf } from './shelfcalc'
  import type { Game } from './types'

  type View = 'list' | 'view' | 'pick'
  const adding = shelfUi.adding
  let view = $state<View>(shelfUi.open && !adding.length ? 'view' : 'list')
  let sel = $state(shelfUi.open || shelfKeys()[0] || '')
  let naming = $state<'new' | 'rename' | null>(null)
  let ruling = $state<null | { at: number }>(null)
  let sure = $state(false)
  let onlyShelf = $state(false)

  const keys = $derived(shelfKeys())
  const key = $derived(keys.includes(sel) ? sel : (keys[0] ?? ''))
  const rule = $derived(key.startsWith('r:'))
  const games = $derived(key ? shelfGames(key) : [])
  const look = $derived(key ? lookOfShelf(key) : { color: COLORS[0] })
  const onHomeNow = $derived(meta().home.includes(key))
  const inShelf = $derived(new Set(rule ? games.map(g => g.id) : (collections()[nameOf(key)] ?? [])))
  const hid = $derived(hidden())
  const all = $derived(app.games.filter(g => !hid.has(g.id)).slice().sort((a, b) => a.title.localeCompare(b.title)))
  const pickList = $derived(onlyShelf ? all.filter(g => inShelf.has(g.id)) : all)
  const picture = (k: string) => { const id = lookOfShelf(k).game; return id ? app.games.find(g => g.id === id) : undefined }

  function go(v: View) { view = v; sure = false; setTimeout(() => focusFirst(), 70) }
  const back = () => { if (naming || ruling) { naming = null; ruling = null; setTimeout(() => focusFirst(), 70) } else if (view === 'pick') go('view'); else if (view === 'view') go('list'); else closeOv('shelves') }
  // the name field and the rule editor take "back" for themselves while they are open
  $effect(() => { backHandlers.shelves = back; setTimeout(() => focusFirst(), 90); return () => { delete backHandlers.shelves } })

  async function press(k: string) {
    sel = k; sure = false
    if (!adding.length) { go('view'); return }
    if (k.startsWith('r:')) { toast(tr('An automatic shelf fills itself')); return }
    await setOnShelf(k, adding, true)
    toast(tf('{0} games put on {1}', adding.length, raw(nameOf(k))))
    closeOv('shelves')
  }
  async function named(v: string) {
    if (!v) return
    if (naming === 'rename') sel = await renameShelf(key, v)
    else {
      const k = await createShelf(v)
      if (!k) return
      sel = k
      if (adding.length) await press(k); else go('pick')
    }
  }
  async function del() {
    if (!sure) { sure = true; return }
    await removeShelf(key); sel = ''; go('list')
  }
  const open = (g: Game) => { closeOv('shelves'); setTab('home'); showGame(g) }
  const ruleAt = () => rules().findIndex(r => r.name === nameOf(key))
  async function saveRule(r: Parameters<typeof saveRules>[0][number]) {
    const l = [...rules()], at = ruling!.at
    if (at >= 0 && l[at].name !== r.name) { sel = await renameShelf('r:' + l[at].name, r.name); r = { ...r, name: nameOf(sel) }; l[at] = r }
    else if (at >= 0) l[at] = r
    else l.push(r)
    await saveRules(l); sel = 'r:' + r.name
  }
</script>

<div class="sv lg-scrim">
  <div class="panel lg" data-ov>
    <header>
      <div class="ht">
        <div class="lg-title">{#if view === 'list'}{adding.length ? tf('Put {0} games on a shelf', adding.length) : tr('Shelves')}{:else}{raw(nameOf(key))}{/if}</div>
        <div class="lg-sub">
          {#if view === 'list'}{tr(adding.length ? 'Choose a shelf.' : 'Your own groups of games. Each player has their own.')}
          {:else if view === 'pick'}{tf('{0} on this shelf', inShelf.size)}
          {:else}{tr(rule ? 'This shelf fills itself by its rule.' : 'Press a game to open it.')}{/if}
        </div>
      </div>
      {#if view === 'list'}
        <button class="lg-pill sm" data-f onclick={() => (naming = 'new')}><Icon name="plus" size={22} />{tr('New shelf')}</button>
        {#if !adding.length}<button class="lg-pill sm" data-f onclick={() => (ruling = { at: -1 })}><Icon name="wand" size={22} />{tr('New automatic shelf')}</button>{/if}
        <button class="lg-pill sm quiet" data-f onclick={() => closeOv('shelves')}>{tr('Close')}</button>
      {:else if view === 'view'}
        {#if rule}<button class="lg-pill sm" data-f onclick={() => (ruling = { at: ruleAt() })}><Icon name="wrench" size={22} />{tr('Edit rule')}</button>
        {:else}<button class="lg-pill sm pri" data-f data-default={games.length ? undefined : ''} onclick={() => go('pick')}><Icon name="plus" size={22} />{tr('Add or remove games')}</button>{/if}
        <button class="lg-pill sm quiet" data-f onclick={back}>{tr('Back')}</button>
      {:else}
        <button class="lg-pill sm" data-f aria-pressed={onlyShelf} onclick={() => (onlyShelf = !onlyShelf)}>{tr(onlyShelf ? 'Show all games' : 'Show only this shelf')}</button>
        <button class="lg-pill sm pri" data-f onclick={back}>{tr('Done')}</button>
      {/if}
    </header>

    {#if view === 'list'}
      {#if !keys.length}
        <div class="empty">{tr('No shelves yet. Make one and put your games on it.')}</div>
      {:else}
        <div class="two">
          <div class="shelves scroll">
            {#each keys as k (k)}
              {@const p = picture(k)}
              {@const n = shelfGames(k).length}
              <button class="sh lg-inset quiet" class:cur={k === key} data-f data-default={k === key ? '' : undefined} onfocus={() => { if (sel !== k) { sel = k; sure = false } }} onclick={() => press(k)}>
                <span class="mk" style:--c={lookOfShelf(k).color}>{#if p}<Art g={p} />{:else}<Icon name={k.startsWith('r:') ? 'wand' : 'library'} size={26} />{/if}</span>
                <span class="nm"><b data-raw>{nameOf(k)}</b><small>{n === 1 ? tr('1 game') : tf('{0} games', n)}</small></span>
                {#if meta().home.includes(k)}<span class="hm" title={tr('Shown on Home')}><Icon name="home" size={20} /></span>{/if}
              </button>
            {/each}
          </div>
          {#if !adding.length && key}
            <div class="side scroll">
              <div class="grp">
                <button class="lg-pill sm" data-f onclick={() => (naming = 'rename')}><Icon name="pen" size={20} />{tr('Rename')}</button>
                <button class="lg-pill sm" data-f disabled={keys.indexOf(key) === 0} onclick={() => moveShelf(key, -1)}><Icon name="up" size={20} />{tr('Move up')}</button>
                <button class="lg-pill sm" data-f disabled={keys.indexOf(key) === keys.length - 1} onclick={() => moveShelf(key, 1)}><Icon name="down" size={20} />{tr('Move down')}</button>
              </div>
              <button class="lg-pill sm wide" data-f aria-pressed={onHomeNow} onclick={() => showOnHome(key, !onHomeNow)}><Icon name={onHomeNow ? 'check' : 'home'} size={20} />{tr(onHomeNow ? 'Shown on Home' : 'Show on Home')}</button>
              <div class="lg-cap">{tr('Colour')}</div>
              <div class="swatches">
                {#each COLORS as c, i}<button class="swatch" class:on={look.color === c} style:--c={c} data-f aria-label={tf('Colour {0}', i + 1)} aria-pressed={look.color === c} onclick={() => setShelfLook(key, { ...look, color: c })}></button>{/each}
              </div>
              {#if games.length}
                <div class="lg-cap">{tr('Picture')}</div>
                <div class="pics">
                  <button class="pic none" class:on={!look.game} data-f aria-label={tr('No picture')} onclick={() => setShelfLook(key, { color: look.color })}><Icon name="x" size={22} /></button>
                  {#each games.slice(0, 11) as g (g.id)}<button class="pic" class:on={look.game === g.id} data-f aria-label={g.title} onclick={() => setShelfLook(key, { color: look.color, game: g.id })}><Art {g} /></button>{/each}
                </div>
              {/if}
              <button class="lg-pill sm wide quiet del" data-f onclick={del}>{tr(sure ? 'Press again to delete. The games stay.' : 'Delete shelf')}</button>
            </div>
          {/if}
        </div>
      {/if}
    {:else}
      {@const list = view === 'pick' ? pickList : games}
      <div class="gridw scroll">
        {#if !list.length}<div class="empty">{tr('No games here yet.')}</div>{/if}
        <div class="grid">
          {#each list as g, i (g.id)}
            <button class="cv plain" class:off={view === 'pick' && !inShelf.has(g.id)} data-f data-default={i === 0 ? '' : undefined} aria-pressed={view === 'pick' ? inShelf.has(g.id) : undefined}
              onclick={() => (view === 'pick' ? setOnShelf(key, [g.id], !inShelf.has(g.id)) : open(g))}>
              <Art {g} pos="60% 50%" />
              {#if view === 'pick'}<i class="tick" class:on={inShelf.has(g.id)}>{#if inShelf.has(g.id)}<Icon name="check" size={18} />{/if}</i>{/if}
              <span class="ct" data-raw>{g.title}</span>
            </button>
          {/each}
        </div>
      </div>
    {/if}
  </div>
</div>

{#if naming}<AskText title={tr('Name of the shelf')} value={naming === 'rename' ? nameOf(key) : ''} placeholder={tr('For example Co-op')} onsave={named} onclose={() => { naming = null; setTimeout(() => focusFirst(), 70) }} />{/if}
{#if ruling}
  <RuleEditor initial={ruling.at >= 0 ? rules()[ruling.at] : undefined} onclose={() => { ruling = null; setTimeout(() => focusFirst(), 70) }} onsave={saveRule}
    ondelete={ruling.at >= 0 ? async () => { await removeShelf(key); sel = ''; go('list') } : undefined} />
{/if}

<style>
  .sv { z-index: 60; }
  .panel { width: 1660px; height: 920px; padding: 36px 40px; display: flex; flex-direction: column; gap: 24px; }
  header { display: flex; align-items: center; gap: 14px; }
  .ht { flex: 1; min-width: 0; }
  .ht .lg-title { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .two { flex: 1; min-height: 0; display: flex; gap: 28px; }
  .shelves { flex: 1; display: flex; flex-direction: column; gap: 12px; padding: 8px 12px; }
  .sh { display: flex; align-items: center; gap: 20px; padding: 12px 20px; min-height: 88px; border-radius: 26px; text-align: left; flex: none; }
  .sh.cur:not(:focus) { background: rgba(255, 255, 255, 0.11); }
  .mk { position: relative; width: 64px; height: 64px; flex: none; border-radius: 20px; overflow: hidden; display: grid; place-items: center; background: color-mix(in srgb, var(--c) 45%, rgba(10, 12, 22, 0.6)); box-shadow: 0 0 0 2px var(--c); }
  .nm { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
  .nm b { font-size: 1.3125rem; font-weight: 680; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .nm small { font-size: 1rem; opacity: 0.7; }
  .hm { opacity: 0.75; }
  .side { width: 640px; flex: none; display: flex; flex-direction: column; gap: 18px; padding: 8px 16px; }
  .side > * { flex: none; }
  .grp { display: flex; flex-wrap: wrap; gap: 12px; }
  .wide { justify-content: center; }
  .swatches, .pics { display: flex; flex-wrap: wrap; gap: 14px; }
  .swatch { width: 52px; height: 52px; border-radius: 50%; border: 0; background: var(--c); cursor: pointer; transition: transform 0.25s var(--spring), box-shadow 0.2s; }
  .pic { position: relative; width: 84px; height: 84px; border-radius: 22px; overflow: hidden; border: 0; padding: 0; background: rgba(255, 255, 255, 0.08); color: var(--dim); display: grid; place-items: center; cursor: pointer; transition: transform 0.25s var(--spring), box-shadow 0.2s; }
  .swatch.on, .pic.on { box-shadow: 0 0 0 3px #0a0c14, 0 0 0 5px rgba(255, 255, 255, 0.75); }
  .swatch:focus, .pic:focus { outline: none; transform: scale(1.12); box-shadow: 0 0 0 4px #fff, 0 10px 24px rgba(0, 0, 0, 0.5); }
  .del { margin-top: auto; height: auto; min-height: 56px; white-space: normal; text-align: center; line-height: 1.3; padding-block: 10px; }
  .gridw { flex: 1; min-height: 0; padding: 10px 14px; }
  .grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 18px; }
  .cv { position: relative; aspect-ratio: 3 / 4; border-radius: 22px; overflow: hidden; transition: transform 0.25s var(--spring), box-shadow 0.2s, opacity 0.2s; }
  .cv.off :global(.art) { opacity: 0.45; }
  .cv:focus { outline: none; transform: scale(1.06); box-shadow: 0 0 0 3px #fff, 0 20px 40px rgba(0, 0, 0, 0.55); z-index: 2; }
  .ct { position: absolute; left: 0; right: 0; bottom: 0; padding: 34px 14px 12px; font-size: 1rem; font-weight: 640; text-align: left; background: linear-gradient(0deg, rgba(4, 5, 9, 0.9), transparent); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .tick { position: absolute; right: 10px; top: 10px; width: 32px; height: 32px; border-radius: 50%; display: grid; place-items: center; background: rgba(4, 5, 9, 0.55); border: 2px solid rgba(255, 255, 255, 0.7); z-index: 1; }
  .tick.on { background: #fff; color: #0a0c14; border-color: #fff; }
  .empty { padding: 60px 8px; text-align: center; color: var(--dim); font-size: 1.25rem; }
</style>
