<script lang="ts">
  // A second controller pressed A or Start on Home: who is playing with it?
  import Icon from './Icon.svelte'
  import Sheet from './Sheet.svelte'
  import Avatar from './Avatar.svelte'
  import Pin from './Pin.svelte'
  import { app, toast } from './state.svelte'
  import { backHandlers } from './nav'
  import { api } from './api'
  import { lockText } from './parent.svelte'
  import { tf, tr, raw } from './lang.svelte'
  import { players, join, cancelJoin, playerNumber } from './players.svelte'
  import { buzz } from './padfx.svelte'
  import type { Profile } from './types'

  const n = $derived(players.seats.length + 2)
  const who = $derived(app.profiles.filter(p => p.kind.kind === 'full'))
  let ask = $state<Profile | null>(null)
  let pin: Pin | undefined = $state()

  function choose(p: Profile | null) {
    if (p?.pin) { ask = p; return }
    done(p)
  }
  function done(p: Profile | null) {
    const pad = players.joining
    join(pad, { id: p?.id ?? null, name: p ? raw(p.name) : tr('Guest'), guest: !p })
    toast(tf('{0} joined as player {1}', p ? raw(p.name) : tr('Guest'), playerNumber(pad)))
    buzz(0.3, 0.15, 140)
  }
  let note = $state('')
  async function check(code: string) {
    if (!ask) return
    const r = await api.pinCheck(ask.id!, code)
    if (r.ok) { const p = ask; ask = null; note = ''; done(p) } else { note = lockText(r); pin?.wrong() }
  }
  $effect(() => { backHandlers.padjoin = () => { if (ask) ask = null; else cancelJoin() }; return () => { delete backHandlers.padjoin } })
</script>

<Sheet eyebrow={tf('Player {0}', n)} title={ask ? tf('PIN for {0}', raw(ask.name)) : tr('Who is playing?')} sub={ask ? '' : tr('This controller joins as another player. Pick a profile, or play as a guest.')} z={90}>
  {#snippet mark()}<Icon name="pad" size={54} />{/snippet}
  {#snippet children()}
    {#if ask}
      <Pin bind:this={pin} {note} title={tr('Enter the PIN')} onsubmit={check} oncancel={() => (ask = null)} />
    {:else}
      <div class="who">
        {#each who as p, i (p.id)}
          <button class="pick lg-inset" data-f data-default={i === 0 ? '' : undefined} onclick={() => choose(p)}><span class="av"><Avatar id={p.id} name={p.name} /></span><span class="nm">{p.name}</span>{#if p.pin}<Icon name="lock" size={18} />{/if}</button>
        {/each}
        <button class="pick lg-inset" data-f data-default={who.length === 0 ? '' : undefined} onclick={() => choose(null)}><span class="av guest"><Icon name="user" size={26} /></span><span class="nm">Guest</span></button>
      </div>
    {/if}
  {/snippet}
  {#snippet actions()}<button class="lg-pill quiet" data-f onclick={cancelJoin}>Not now</button>{/snippet}
</Sheet>

<style>
  .who { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; max-height: 374px; overflow: hidden auto; scrollbar-width: none; padding: 30px; margin: -26px; }
  .pick { display: flex; align-items: center; gap: 18px; height: 84px; padding: 0 24px 0 16px; border-radius: 42px; font-size: 1.3125rem; font-weight: 650; color: var(--ink); }
  .av { position: relative; width: 56px; height: 56px; flex: none; border-radius: 50%; overflow: hidden; display: grid; place-items: center; }
  .av.guest { background: rgba(255, 255, 255, 0.14); }
  .pick:focus .av.guest { background: rgba(10, 12, 20, 0.12); }
  .nm { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
