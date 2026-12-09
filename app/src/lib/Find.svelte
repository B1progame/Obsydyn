<script lang="ts">
  import Art from './Art.svelte'
  import Icon from './Icon.svelte'
  import Keys from './Keys.svelte'
  import { app, closeOv, openOv, srcLabel } from './state.svelte'
  import { CATS } from './settings-data'
  import { t } from './i18n'

  const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  function score(q: string, s: string) {
    q = norm(q); s = norm(s)
    if (!q) return 0
    if (s.startsWith(q)) return 3
    if (s.includes(q)) return 2
    let i = 0; for (const c of s) if (c === q[i]) i++
    return i === q.length ? 1 : 0
  }
  const games = $derived(app.findText ? app.games.map(g => ({ g, s: Math.max(score(app.findText, g.title), score(app.findText, g.sub) - 0.5) })).filter(x => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 8).map(x => x.g) : [...app.games].slice(0, 6))
  const sets = $derived(app.findText ? CATS.filter(c => score(app.findText, t(c.key) + ' ' + c.kw) > 0 || c.kw.split(' ').some(w => score(app.findText, w) >= 2)).slice(0, 4) : [])

  function openGame(id: string) { closeOv('find'); app.detailFor = app.games.find(g => g.id === id) ?? null; app.tab = 'home' }
  function openSet(id: string) { closeOv('find'); app.settingsCat = id; openOv('settings') }
</script>

<div class="find" data-ov>
  <div class="left">
    <div class="field glass"><Icon name="search" size={30} /><span>{app.findText || t('search')}</span><i class="caret"></i></div>
    <Keys bind:value={app.findText} onenter={() => closeOv('find')} max={30} />
  </div>
  <div class="right scroll">
    {#if games.length}<div class="eyebrow">Games</div>{/if}
    {#each games as g (g.id)}
      <button class="res plain" data-f onclick={() => openGame(g.id)}>
        <span class="th"><Art {g} /></span>
        <span class="tt">{g.title}<small>{srcLabel(g.source)}</small></span>
      </button>
    {/each}
    {#if sets.length}<div class="eyebrow gap">Settings</div>{/if}
    {#each sets as c}
      <button class="res plain" data-f onclick={() => openSet(c.id)}><span class="th ic"><Icon name={c.icon} size={30} /></span><span class="tt">{t(c.key)}</span></button>
    {/each}
    {#if app.findText && !games.length && !sets.length}<div class="muted none">Nothing found for "{app.findText}".</div>{/if}
  </div>
</div>

<style>
  .find { position: absolute; inset: 0; z-index: 65; background: rgba(4, 5, 9, 0.84); backdrop-filter: blur(40px); display: grid; grid-template-columns: 1fr 760px; gap: 56px; padding: 150px 96px 80px 96px; animation: in 0.35s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .left { display: flex; flex-direction: column; gap: 36px; align-items: center; justify-content: center; }
  .field { align-self: stretch; height: 88px; border-radius: 44px; display: flex; align-items: center; gap: 18px; padding: 0 34px; font-size: 2rem; font-weight: 600; }
  .field span { flex: 1; color: var(--ink); }
  .caret { width: 3px; height: 40px; background: var(--ac); animation: bl 1s steps(2) infinite; }
  @keyframes bl { 50% { opacity: 0; } }
  .right { display: flex; flex-direction: column; gap: 12px; padding: 6px 14px 40px; margin: 0 -14px; }
  .gap { margin-top: 18px; }
  .res { display: flex; align-items: center; gap: 22px; padding: 12px 22px 12px 12px; border-radius: 28px; text-align: left; background: rgba(255, 255, 255, 0.05); border: 1px solid var(--line); }
  .res:focus { background: rgba(255, 255, 255, 0.18); transform: scale(1.02); }
  .th { position: relative; width: 84px; height: 84px; border-radius: 20px; overflow: hidden; flex: none; }
  .th.ic { display: grid; place-items: center; background: rgba(255, 255, 255, 0.1); }
  .tt { display: flex; flex-direction: column; gap: 4px; font-size: 1.5rem; font-weight: 650; }
  .tt small { font-size: 1rem; font-weight: 550; color: var(--dim); }
  .none { font-size: 1.4rem; padding: 40px 10px; }
</style>
