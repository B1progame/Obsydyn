<script lang="ts">
  import Icon from './Icon.svelte'
  import Art from './Art.svelte'
  import Cards from './Cards.svelte'
  import { MODRINTH, type Card } from './catalog'
  import { app, closeOv, pv, setP, toast, profile, playGame } from './state.svelte'
  import { api } from './api'
  import { backHandlers, focusFirst } from './nav'

  type Pack = { id: string; name: string; sub: string; scene: Card['scene']; pal: Card['pal']; seed: number; secs: number; img?: string; sent?: boolean }
  const g = $derived(app.launcherFor!)
  const lunar = $derived(g.title.includes('Lunar'))
  const key = $derived(lunar ? 'mc_lunar' : 'mc_modrinth')
  const accKey = $derived(lunar ? 'mc_acct_lunar' : 'mc_acct_modrinth')
  const who = $derived(profile()?.name ?? 'Player')

  // everything below is stored per profile, so every person has their own packs and Minecraft account
  const packs = $derived.by<Pack[]>(() => { try { return JSON.parse(pv(key, '[]')) } catch { return [] } })
  const acct = $derived(pv(accKey, ''))
  let signing = $state(false)
  let nick = $state('')

  const LUNAR_VERSIONS: Card[] = ['1.21.4', '1.21.1', '1.20.6', '1.8.9 PvP'].map((v, i) => ({
    id: 'lv' + i, title: 'Minecraft ' + v, sub: v.includes('1.8') ? 'Classic combat, Lunar mods' : 'Fabric with Lunar mods', scene: 'blocks',
    pal: MODRINTH.Modpacks[i % MODRINTH.Modpacks.length].pal, seed: 11 + i * 17,
  }))
  let live = $state<Card[]>([])
  let loading = $state(false)
  const catalog = $derived(lunar ? LUNAR_VERSIONS : live.length ? live : MODRINTH.Modpacks)
  // real modpacks from Modrinth's public API, falls back to the built-in list when offline
  $effect(() => {
    if (lunar || app.offline) return
    loading = true
    const ctl = new AbortController()
    fetch('https://api.modrinth.com/v2/search?limit=12&index=downloads&facets=' + encodeURIComponent('[["project_type:modpack"]]'), { signal: ctl.signal })
      .then(r => r.json())
      .then(j => { live = (j.hits as any[]).map((h, i) => ({ id: h.slug, title: h.title, sub: String(h.description).slice(0, 60), tag: h.categories?.[0], scene: 'blocks' as const, pal: MODRINTH.Modpacks[i % 4].pal, seed: 5 + i * 9, img: h.icon_url || undefined, url: 'https://modrinth.com/modpack/' + h.slug })) })
      .catch(() => {})
      .finally(() => (loading = false))
    return () => ctl.abort()
  })

  async function save(l: Pack[]) { await setP(key, JSON.stringify(l)) }
  async function add(c: Card) {
    if (packs.some(p => p.id === c.id)) { toast(`${c.title} is already in ${who}'s list.`); return }
    await save([...packs, { id: c.id, name: c.title, sub: c.sub, scene: c.scene, pal: c.pal, seed: c.seed, secs: 0, img: c.img }])
    toast(`${c.title} added for ${who}.`)
  }
  async function remove(p: Pack) { await save(packs.filter(x => x.id !== p.id)); toast(`${p.name} removed from ${who}'s list.`) }
  async function signIn() {
    const n = nick.trim(); if (!n) return
    await setP(accKey, n); signing = false; nick = ''; toast(`Signed in as ${n}.`)
  }
  async function guestMode() { await setP(accKey, 'guest'); toast('Playing as guest. Nothing is saved to an account.') }
  async function signOut() { await setP(accKey, ''); toast('Signed out for this profile.') }
  function play(p: Pack) {
    if (!acct) { toast('Sign in or choose guest first.'); return }
    if (lunar) { toast('Opening Lunar Client. Pick ' + p.name + ' there.'); realUi(); return }
    if (!p.sent) {
      // first time: hand the pack to the real Modrinth App, which asks to install it
      api.openUrl('modrinth://modpack/' + p.id)
      toast('Modrinth App will ask to install ' + p.name + '. Press Play there once it is done.')
      save(packs.map(x => x.id === p.id ? { ...x, sent: true } : x))
    } else { toast('Opening Modrinth App. ' + p.name + ' is in its Library.'); realUi() }
  }
  function realUi() { playGame({ ...g, page: 'standard' }) }
  function back() { if (signing) signing = false; else closeOv('mclauncher') }
  $effect(() => { backHandlers.mclauncher = back; return () => { delete backHandlers.mclauncher } })
  $effect(() => { const t = setTimeout(() => focusFirst('[data-default]'), 80); return () => clearTimeout(t) })
</script>

<div class="mc" data-ov>
  <i class="blob b1" style:background={g.palette[2]}></i><i class="blob b2" style:background={g.palette[1]}></i>
  <div class="shell">
    <aside class="side" data-col="a">
      <div class="logo" style="--g:linear-gradient(135deg,{g.palette[1]},{g.palette[2]})"><Icon name="cube" size={44} /></div>
      <div class="big">{lunar ? 'Lunar Client' : 'Modrinth'}</div>
      <div class="muted who">For {who}</div>

      <div class="acc glass">
        <div class="eyebrow">Minecraft account</div>
        {#if acct}
          <div class="nm">{acct === 'guest' ? 'Guest' : acct}</div>
          <div class="muted small">{acct === 'guest' ? 'Plays offline, nothing is kept' : 'Signed in for this profile only'}</div>
          <button class="btn" data-f onclick={signOut}>Sign out</button>
        {:else if signing}
          <input class="inp" data-f placeholder="Minecraft name" bind:value={nick} onkeydown={e => { if (e.key === 'Enter') signIn() }} />
          <div class="two"><button class="btn primary" data-f onclick={signIn}>Sign in</button><button class="btn" data-f onclick={() => (signing = false)}>Cancel</button></div>
        {:else}
          <div class="muted small">Each profile signs in on its own.</div>
          <button class="btn primary" data-f data-default onclick={() => (signing = true)}>Sign in</button>
          <button class="btn" data-f onclick={guestMode}>Play as guest</button>
        {/if}
      </div>

      <button class="btn wide" data-f onclick={realUi}><Icon name="globe" size={22} />Open the real {lunar ? 'Lunar Client' : 'Modrinth App'}</button>
      <button class="btn wide close" data-f onclick={() => closeOv('mclauncher')}><Icon name="left" size={22} />Back</button>
    </aside>

    <main class="main scroll" data-col="b">
      <div class="h2">{lunar ? 'Your versions' : 'Your modpacks'}</div>
      <div class="lead">{lunar ? 'Versions set up for' : 'Modpacks saved for'} {who}. Other profiles have their own list.</div>
      <div class="grid">
        {#each packs as p (p.id)}
          <div class="pk">
            <button class="pc plain" data-f data-default={acct ? '' : undefined} onclick={() => play(p)} onoptions={() => remove(p)}>
              {#if p.img}<img class="im" src={p.img} alt="" />{:else}<Art scene={p.scene} pal={p.pal} seed={p.seed} />{/if}<span class="sh"></span>
              <span class="tx">{p.name}<small>{p.sub}</small></span>
              <span class="go"><Icon name="play" size={22} />Play</span>
            </button>
          </div>
        {:else}
          <div class="empty glass">Nothing here yet. Add one below.</div>
        {/each}
      </div>
      {#if packs.length}<div class="muted small tip">Press O on a card to remove it.</div>{/if}
      <div class="h2 sp">{lunar ? 'Add a version' : 'Add a modpack'}{#if loading}<span class="muted small"> loading from Modrinth...</span>{/if}</div>
      <Cards items={catalog} onpick={add} />
    </main>
  </div>
</div>

<style>
  .mc { position: absolute; inset: 0; z-index: 61; background: radial-gradient(120% 90% at 20% 0%, #151a33 0%, #080a14 60%, #04050a 100%); animation: in 0.45s var(--ease); overflow: hidden; }
  @keyframes in { from { opacity: 0; transform: scale(1.03); } }
  .blob { position: absolute; border-radius: 50%; filter: blur(120px); opacity: 0.32; pointer-events: none; }
  .b1 { width: 700px; height: 700px; left: -160px; top: 360px; }
  .b2 { width: 620px; height: 620px; right: -100px; top: -160px; }
  .shell { position: absolute; inset: 0; display: grid; grid-template-columns: 560px 1fr; }
  .side { padding: 64px 40px 40px 96px; display: flex; flex-direction: column; gap: 14px; }
  .logo { width: 96px; height: 96px; border-radius: 28px; display: grid; place-items: center; background: var(--g); box-shadow: 0 14px 40px rgba(0, 0, 0, 0.5); color: #fff; }
  .big { font-size: 3.6rem; font-weight: 800; letter-spacing: -0.04em; margin-top: 10px; }
  .who { margin: -6px 0 10px; font-size: 1.2rem; }
  .acc { padding: 22px 24px; border-radius: 28px; display: flex; flex-direction: column; gap: 10px; }
  .nm { font-size: 1.7rem; font-weight: 700; }
  .two { display: flex; gap: 10px; }
  .inp { height: 56px; border-radius: 18px; padding: 0 18px; font-size: 1.2rem; background: rgba(255, 255, 255, 0.1); border: 1px solid var(--line); color: var(--ink); }
  .inp:focus { outline: none; box-shadow: 0 0 0 3px #fff; }
  .wide { width: 100%; justify-content: center; gap: 12px; }
  .close { margin-top: auto; }
  .main { padding: 70px 96px 80px 20px; overflow-y: auto; height: 100%; }
  .lead { color: var(--dim); font-size: 1.15rem; margin: 6px 0 24px; }
  .sp { margin-top: 44px; }
  .grid { display: flex; flex-wrap: wrap; gap: 22px; padding: 12px 6px; margin: -12px -6px; }
  .pc { position: relative; width: 300px; aspect-ratio: 4/5; border-radius: 28px; overflow: hidden; border: 1px solid var(--line); text-align: left; display: block; }
  .im { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .sh { position: absolute; inset: 0; background: linear-gradient(0deg, rgba(0, 0, 0, 0.9), transparent 62%); }
  .tx { position: absolute; left: 20px; right: 20px; bottom: 20px; font-size: 1.4rem; font-weight: 700; display: flex; flex-direction: column; gap: 2px; }
  .tx small { font-size: 0.95rem; font-weight: 500; color: rgba(255, 255, 255, 0.7); }
  .go { position: absolute; right: 16px; top: 16px; display: flex; align-items: center; gap: 6px; padding: 8px 14px; border-radius: 20px; background: rgba(0, 0, 0, 0.45); backdrop-filter: blur(14px); font-weight: 600; opacity: 0; transition: opacity 0.2s; }
  .pc:focus .go, .pc:hover .go { opacity: 1; }
  .pc:focus { transform: scale(1.04); box-shadow: 0 0 0 4px #fff, 0 24px 60px rgba(0, 0, 0, 0.5); z-index: 2; }
  .empty { padding: 34px 40px; border-radius: 26px; color: var(--dim); font-size: 1.2rem; }
  .tip { margin-top: 14px; }
</style>
