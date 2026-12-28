<script lang="ts">
  // LAN party: other Obsydyn PCs on the same network, the games you have in common, hosting a game (its own
  // server program when the game has one) and inviting players. Local network only; off until you turn it on.
  import Icon from './Icon.svelte'
  import Row from './Row.svelte'
  import AskText from './AskText.svelte'
  import { api } from './api'
  import { app, closeOv, toast, playTotal, playGame } from './state.svelte'
  import { focusFirst, backHandlers } from './nav'
  import { tr, tf, raw } from './lang.svelte'
  import { onMount } from 'svelte'
  import type { LanState, LanPeer, LanServer } from './w3atypes'

  let s = $state<LanState | null>(null)
  let peers = $state<LanPeer[] | null>(null)
  let scanning = $state(false)
  let servers = $state<LanServer[]>([])
  let gameId = $state('')
  let ask = $state<'note' | 'port' | null>(null)
  let note = $state('')
  let port = $state(0)

  const mine = $derived(app.games.filter(g => g.installed && g.source !== 'app'))
  const titles = $derived(mine.map(g => g.title))
  const pickable = $derived([...mine].sort((a, b) => playTotal(b) - playTotal(a)).slice(0, 14))
  const game = $derived(mine.find(g => g.id === gameId) ?? pickable[0])
  const hosting = $derived(s?.hosting ?? null)

  onMount(() => { api.lanState().then(x => (s = x)).catch(e => toast(String(e))); setTimeout(() => focusFirst('[data-default]'), 80) })
  $effect(() => { backHandlers.lan = () => closeOv('lan'); return () => { delete backHandlers.lan } })
  $effect(() => { const id = game?.id; servers = []; if (id) api.lanServers(id).then(v => { if (id === game?.id) servers = v }).catch(() => {}) })
  // invites arriving while this page is open
  $effect(() => { if (!s?.on) return; const t = setInterval(() => api.lanState().then(x => (s = x)).catch(() => {}), 4000); return () => clearInterval(t) })

  async function power(on: boolean) {
    try { s = await api.lanSet(on, titles); peers = null; if (on) scan() } catch (e) { toast(String(e)) }
  }
  async function scan() {
    scanning = true
    try { peers = await api.lanScan(titles) } catch (e) { toast(String(e)); peers = [] }
    scanning = false
  }
  async function host(on: boolean) {
    try { s = await api.lanHost(on && game ? game.title : '', note, port) } catch (e) { toast(String(e)) }
  }
  const invite = (p: LanPeer) => hosting && api.lanInvite(p.addr, p.port, hosting.game, hosting.note, hosting.port).then(() => toast(tf('{0} was invited', raw(p.name)))).catch(e => toast(String(e)))
  const startServer = (v: LanServer) => game && api.lanServerStart(game.id, v.path).then(() => toast('The server is starting')).catch(e => toast(String(e)))
  const clearInvites = () => api.lanInviteClear().then(x => (s = x))
  const playIt = (t: string) => { const g = mine.find(x => x.title.toLowerCase() === t.toLowerCase()) ?? mine.find(x => x.title.toLowerCase().includes(t.toLowerCase())); if (g) { closeOv('lan'); playGame(g) } }
  const owns = (t: string) => titles.some(x => x.toLowerCase() === t.toLowerCase())
  const addr = (p: { addr: string; port?: number }, hp: number) => p.addr + (hp ? ':' + hp : '')
</script>

<div class="dp lg-scrim" data-ov>
  <div class="in">
    <div class="head">
      <button class="btn round plain-ring" data-f data-default onclick={() => closeOv('lan')} aria-label={tr('Back')}><Icon name="left" size={28} /></button>
      <div class="tt"><div class="eyebrow">Local network</div><h1>LAN party</h1></div>
      {#if s?.on}<div class="sum"><b>{raw(s.name)}</b><small>{raw(s.ip)}</small></div>{/if}
    </div>

    <div class="cols">
      <div class="main scroll">
        <Row label="Show this PC to others on the network" desc="Other Obsydyn PCs see this PC's name and the titles of your installed games, only on your own network. Nothing goes through the internet." kind="toggle" on={!!s?.on} onchange={v => power(!!v)} />
        {#if s?.on}
          <div class="sub">PCs on this network<button class="link" data-f onclick={scan} disabled={scanning}>{scanning ? tr('Looking…') : tr('Look again')}</button></div>
          {#if peers && !peers.length}<div class="lead">No other Obsydyn PC found. They need Obsydyn open with LAN party on, on the same network.</div>{/if}
          {#each peers ?? [] as p (p.addr + p.port)}
            <div class="peer lg-inset">
              <div class="pt"><b>{raw(p.name)}</b><small>{p.common.length ? tf('{0} games in common', p.common.length) : tr('No games in common')} · {tf('{0} games', p.games)}</small></div>
              {#if hosting}<button class="lg-pill sm" data-f type="button" onclick={() => invite(p)}><Icon name="plus" size={20} />Invite</button>{/if}
              {#if p.hosting}<div class="host"><Icon name="play" size={18} /><span>{tf('Hosting {0}', raw(p.hosting.game))}{p.hosting.note ? ' · ' + p.hosting.note : ''}</span><em>{raw(addr(p, p.hosting.port))}</em>{#if owns(p.hosting.game)}<button class="lg-pill sm" data-f type="button" onclick={() => playIt(p.hosting!.game)}>Play</button>{/if}</div>{/if}
              {#if p.common.length}<div class="chips">{#each p.common.slice(0, 8) as c}<button class="chip plain" data-f type="button" onclick={() => playIt(c)}>{raw(c)}</button>{/each}{#if p.common.length > 8}<span class="more">+{p.common.length - 8}</span>{/if}</div>{/if}
            </div>
          {/each}
        {/if}
      </div>

      <div class="side scroll">
        {#if s?.on}
          {#if s.invites.length}
            <div class="sub">Invitations<button class="link" data-f onclick={clearInvites}>Clear</button></div>
            {#each s.invites as i (i.at + i.addr)}
              <div class="peer lg-inset"><div class="pt"><b>{tf('{0} invites you to {1}', raw(i.from), raw(i.game))}</b><small>{raw(addr(i, i.port))}{i.note ? ' · ' + i.note : ''}</small></div><button class="lg-pill sm" data-f type="button" onclick={() => playIt(i.game)}>Play</button></div>
            {/each}
          {/if}
          <div class="sub">Host a game</div>
          {#if game}
            <Row label="Game" kind="cycle" value={game.id} options={pickable.map(g => ({ v: g.id, l: raw(g.title) }))} onchange={v => (gameId = String(v))} />
            <Row label="Note" desc="For example the map or the rules" kind="button" value={note || 'Add'} onclick={() => (ask = 'note')} />
            <Row label="Port" desc="Shown to the others, to join. Leave it empty when the game finds you by itself." kind="button" value={port ? String(port) : 'Add'} onclick={() => (ask = 'port')} />
            {#if hosting}
              <Row label={tf('Hosting {0}', raw(hosting.game))} desc="The others on the network see it in their list and can join." kind="button" value="Stop" onclick={() => host(false)} />
            {:else}
              <Row label="Show that I host this game" kind="button" value="Host" onclick={() => host(true)} />
            {/if}
            {#each servers as v (v.path)}
              <Row label="Start the server of this game" desc={raw(v.name)} kind="button" value="Start" onclick={() => startServer(v)} />
            {/each}
            {#if !servers.length}<div class="lead">This game has no server program of its own in its folder. Start the game and host from its menu.</div>{/if}
          {:else}<div class="lead">No installed game yet.</div>{/if}
        {:else}
          <div class="lead">Turn LAN party on to find the PCs of your friends nearby and to see which games you share.</div>
        {/if}
      </div>
    </div>
  </div>
</div>

{#if ask === 'note'}<AskText title="Note for the others" placeholder="For example Survival, no mods" value={note} onsave={x => { note = x.trim(); if (hosting) host(true) }} onclose={() => (ask = null)} />{/if}
{#if ask === 'port'}<AskText title="Port" desc="Numbers only." placeholder="For example 25565" value={port ? String(port) : ''} onsave={x => { const n = parseInt(x, 10); port = n > 0 && n < 65536 ? n : 0; if (hosting) host(true) }} onclose={() => (ask = null)} />{/if}

<style>
  .dp { position: absolute; inset: 0; z-index: 64; background: var(--lg-sheet-bg); backdrop-filter: var(--lg-sheet-blur); padding: 120px 96px 48px; animation: in 0.35s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .in { height: 100%; display: flex; flex-direction: column; gap: 28px; min-height: 0; }
  .head { display: flex; align-items: center; gap: 24px; }
  .tt { flex: 1; }
  h1 { font-size: 2.75rem; font-weight: 780; letter-spacing: -0.03em; line-height: 1.05; margin: 4px 0 0; }
  .sum { text-align: right; display: flex; flex-direction: column; gap: 2px; }
  .sum b { font-size: 1.5rem; font-weight: 700; }
  .sum small { color: var(--dim); font-size: 1rem; font-variant-numeric: tabular-nums; }
  .round { width: 68px; padding: 0; }
  .cols { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) minmax(340px, 560px); gap: 40px; }
  .main, .side { overflow-y: auto; display: flex; flex-direction: column; gap: 14px; padding: 6px; margin: -6px; min-height: 0; }
  .main > :global(*), .side > :global(*) { flex: none; }
  .sub { display: flex; align-items: center; justify-content: space-between; gap: 14px; font-size: 0.9375rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--faint); margin: 10px 4px 0; }
  .link { background: none; border: 0; color: var(--dim); font: inherit; font-size: 1rem; letter-spacing: 0; text-transform: none; padding: 8px 14px; border-radius: 16px; }
  .lead { font-size: 1.0625rem; color: var(--dim); padding: 4px 8px 8px; line-height: 1.4; }
  .peer { border-radius: 30px; padding: 18px 22px; display: flex; flex-wrap: wrap; align-items: center; gap: 12px 14px; }
  .pt { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
  .pt b { font-size: 1.25rem; font-weight: 640; }
  .pt small { font-size: 1rem; color: var(--dim); }
  .peer .lg-pill { height: 48px; padding: 0 20px; display: inline-flex; align-items: center; gap: 8px; }
  .host { flex-basis: 100%; display: flex; align-items: center; gap: 10px; font-size: 1.0625rem; color: var(--dim); }
  .host span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .host em { font-style: normal; font-variant-numeric: tabular-nums; }
  .chips { flex-basis: 100%; display: flex; flex-wrap: wrap; gap: 10px; }
  .more { align-self: center; color: var(--faint); }
</style>
