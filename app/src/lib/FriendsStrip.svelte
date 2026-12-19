<script lang="ts">
  // Who is playing what: profiles on this PC that have a game running (the active profile and those who
  // joined with a controller), and Steam friends who are in a game, read with the person's own Steam Web
  // API key. Nothing is shown when nobody is playing.
  import Avatar from './Avatar.svelte'
  import { app, byId, gs, profile } from './state.svelte'
  import { api, type Friend } from './api'
  import { players } from './players.svelte'
  import { tr, tf } from './lang.svelte'
  let { localOnly = false }: { localOnly?: boolean } = $props()

  let friends = $state<Friend[]>([])
  let T = 0
  async function load() {
    const key = gs('steam_key')
    if (localOnly || app.offline || (!key && app.native) || Date.now() - T < 120000) return
    T = Date.now()
    try { const me = await api.steamMe(); friends = me || !app.native ? await api.steamFriends(key, me ?? '') : [] } catch { friends = [] }
  }
  $effect(() => { load(); const i = setInterval(load, 180000); return () => clearInterval(i) })

  const run = $derived(app.running[0])
  const title = $derived(run ? byId(run.game)?.title ?? '' : '')
  const local = $derived(run ? [{ id: profile()?.id, name: profile()?.name ?? '' }, ...players.seats.filter(s => !s.guest && s.id !== null).map(s => ({ id: s.id as number, name: s.name }))] : [])
  const guests = $derived(run ? players.seats.filter(s => s.guest).length : 0)
  const online = $derived(friends.filter(f => f.state === 'playing'))
</script>

{#if local.length || online.length}
  <div class="fs" aria-label={tr('Who is playing')}>
    {#each local as p (p.name)}
      <span class="chip lg-inset quiet"><span class="av"><Avatar id={p.id} name={p.name} /></span><span class="tx"><b>{p.name}</b><small>{tr('Here, playing')} {title}</small></span></span>
    {/each}
    {#if guests}<span class="chip lg-inset quiet"><span class="tx"><b>{guests === 1 ? tr('A guest') : tf('{0} guests', guests)}</b><small>{tr('Here, playing')} {title}</small></span></span>{/if}
    {#if !localOnly}
      {#each online.slice(0, 8) as f (f.id)}
        <span class="chip lg-inset quiet"><span class="av">{#if f.avatar}<img src={f.avatar} alt="" />{:else}{f.name[0]}{/if}<i class="dot"></i></span><span class="tx"><b>{f.name}</b><small>{f.game}</small></span></span>
      {/each}
    {/if}
  </div>
{/if}

<style>
  .fs { display: flex; gap: 10px; flex-wrap: wrap; }
  .chip { display: flex; align-items: center; gap: 12px; padding: 8px 18px 8px 8px; border-radius: 30px; min-width: 0; max-width: 340px; }
  .av { position: relative; width: 44px; height: 44px; border-radius: 50%; overflow: hidden; flex: none; display: grid; place-items: center; background: rgba(255, 255, 255, 0.1); font-weight: 700; }
  .av img { width: 100%; height: 100%; object-fit: cover; }
  .dot { position: absolute; right: 1px; bottom: 1px; width: 11px; height: 11px; border-radius: 50%; background: #5fd38a; box-shadow: 0 0 0 2px rgba(8, 10, 20, 0.8); }
  .tx { display: flex; flex-direction: column; min-width: 0; line-height: 1.25; }
  .tx b { font-size: 1.05rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .tx small { color: var(--dim); font-size: 0.85rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
