<script lang="ts">
  // Saves that were already on this PC go to the player signed in without a question (the app decides, see
  // spielerspiel.rs). This sheet only comes up when another player clearly played the game more, and from the game's
  // page to change the answer later. The saves are copied to that player (after a backup); nothing is deleted.
  import { app, closeOv, pid, playGame, toast } from './state.svelte'
  import { api } from './api'
  import { tr, tf } from './lang.svelte'
  import { backHandlers } from './nav'
  import Avatar from './Avatar.svelte'
  const g = $derived(app.saveOwnerFor)
  const people = $derived(app.profiles.filter(p => p.kind.kind === 'full' && p.id != null))
  // the player signed in comes first: two players can carry the same name, so each has their picture
  const order = $derived([...people].sort((a, b) => Number(b.id === pid()) - Number(a.id === pid())))
  let info = $state<{ suggested: number | null; has: number | null } | null>(null)
  let busy = $state(false)
  $effect(() => { const id = g?.id; if (id) api.playersInfo(id).then(v => (info = { suggested: v.suggested_owner, has: v.needs_owner ? null : v.saves_of })).catch(() => (info = { suggested: null, has: null })) })
  const first = $derived(order.some(p => p.id === pid()) ? pid() : order[0]?.id)
  const done = () => { closeOv('saveowner'); app.saveOwnerFor = null }
  async function pick(id: number) {
    if (!g || busy) return
    busy = true
    try { await api.playersAdopt(g.id, id); const game = g; done(); toast('The saves now belong to this player.'); if (app.saveOwnerPlay) playGame(game) } catch (e) { toast(String(e)) }
    busy = false
  }
  // "Not now": the game that was waiting for this answer starts anyway, with the saves as they are
  async function later() {
    const game = g, play = app.saveOwnerPlay
    done()
    if (!game || !play) return
    try { await api.playersLater(game.id) } catch (e) { toast(String(e)) }
    playGame(game)
  }
  $effect(() => { backHandlers.saveowner = () => done(); return () => { delete backHandlers.saveowner } })
</script>

<div class="so" data-ov role="dialog" aria-modal="true" aria-label={g?.title}>
  <div class="eyebrow">{g?.title}</div>
  <div class="h1">{tr('Whose saves are these?')}</div>
  <p class="lead">{tr('Every player gets their own save game in this game. The saves that are already here are copied to the player you choose, after a backup. Nothing is deleted.')}</p>
  <div class="acts">
    {#each order as p (p.id)}
      <button class="lg-pill who" class:pri={p.id === first} data-f data-default={p.id === first ? true : undefined} disabled={busy} onclick={() => pick(p.id!)}>
        <span class="av"><Avatar id={p.id} name={p.name} /></span>
        <span class="txt"><span>{p.name}</span>
          {#if p.id === pid()}<span class="hint">{tr('You, signed in now')}</span>{/if}
          {#if p.id === info?.has}<span class="hint">{tr('Has them now')}</span>{:else if p.id === info?.suggested && p.id !== pid()}<span class="hint">{tr('played most')}</span>{/if}
        </span>
      </button>
    {/each}
  </div>
  <button class="lg-pill" data-f onclick={later}>{tr('Not now')}</button>
</div>

<style>
  .so { position: absolute; inset: 0; z-index: 75; background: var(--lg-sheet-bg); backdrop-filter: var(--lg-sheet-blur); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 26px; padding: 0 48px; box-sizing: border-box; animation: in 0.35s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .h1 { font-size: 2.6rem; line-height: 1.15; text-align: center; max-width: 1100px; text-wrap: balance; overflow-wrap: anywhere; }
  .lead { font-size: 1.25rem; color: var(--dim); text-align: center; max-width: 780px; margin: 0; text-wrap: balance; }
  .who { display: flex; align-items: center; gap: 14px; height: auto; min-height: 76px; padding: 12px 28px 12px 16px; text-align: left; }
  .av { position: relative; width: 52px; height: 52px; flex: none; font-size: 1.3rem; color: #0a0c14; font-weight: 750; }
  .txt { display: flex; flex-direction: column; gap: 2px; }
  .hint { font-size: 0.875rem; font-weight: 500; opacity: 0.7; }
  .acts { display: flex; flex-wrap: wrap; justify-content: center; gap: 16px; }
</style>
