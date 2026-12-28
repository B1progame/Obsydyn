<script lang="ts">
  // A game round: pick the game and the time, and it goes into the encrypted chat as a sentence anyone can read.
  import { app } from './state.svelte'
  import { pairs } from './Opt'
  import Row from './Row.svelte'
  import Icon from './Icon.svelte'
  import { on, call } from './online.svelte'
  import { toast } from './state.svelte'
  import { tr, tf, raw, locale } from './lang.svelte'
  import { tagged } from './rounds'
  import { addRound } from './rounds.svelte'

  let { onsend }: { onsend: (text: string) => Promise<unknown> | void } = $props()
  const games = $derived([...app.games].filter(g => g.installed && g.page !== 'launcher').sort((a, b) => (Number(app.g['played_at:' + b.id] ?? 0)) - Number(app.g['played_at:' + a.id] ?? 0) || a.title.localeCompare(b.title)).slice(0, 40))
  let game = $state(''), when = $state('now')
  const title = $derived(games.find(g => g.id === game)?.title ?? games[0]?.title ?? '')
  function at() {
    const d = new Date()
    if (when === '30') d.setMinutes(d.getMinutes() + 30)
    else if (when === '60') d.setMinutes(d.getMinutes() + 60)
    else if (when === 'eve') { if (d.getHours() >= 20) d.setDate(d.getDate() + 1); d.setHours(20, 0, 0, 0) }
    return d
  }
  // further friends get the same invitation in their own chats; the open chat is always one of the invited
  const others = $derived((on.v?.friends ?? []).filter(f => f.id !== on.chat && !f.blocked))
  let also = $state<string[]>([])
  const flip = (id: string) => (also = also.includes(id) ? also.filter(x => x !== id) : [...also, id])
  // the one who invites is reminded too, once the message has gone
  async function send() {
    const d = at(), name = title
    const text = tagged(tf('Game round: {0}, {1}. Are you in?', raw(name), raw(d.toLocaleString(locale(), { weekday: 'short', hour: '2-digit', minute: '2-digit' }))), 'r', d.getTime())
    // taken before the open chat's send: that one closes this card
    const more = others.filter(f => also.includes(f.id))
    const sent = await onsend(text)
    if (!sent) return
    addRound({ at: d.getTime(), title: name })
    const missed: string[] = []
    for (const f of more) await call('online_send', { user: f.id, text }).catch(() => missed.push(f.name))
    if (missed.length) toast(tf('The invitation did not reach {0}.', raw(missed.join(', '))), 6000)
  }
</script>

{#if games.length}
  <div class="inv">
    <Row label="Game" kind="cycle" value={game || games[0].id} options={games.map(g => ({ v: g.id, l: g.title }))} onchange={v => (game = String(v))} />
    <Row label="When" kind="cycle" value={when} options={pairs([['now', 'Now'], ['30', 'In half an hour'], ['60', 'In an hour'], ['eve', 'At 20:00']])} onchange={v => (when = String(v))} />
    {#if others.length}
      <div class="who" role="group" aria-label={tr('Also invite')}>
        <span>{tr('Also invite')}</span>
        {#each others as f (f.id)}
          <button class="lg-pill sm" class:pri={also.includes(f.id)} data-f aria-pressed={also.includes(f.id)} onclick={() => flip(f.id)}>{#if also.includes(f.id)}<Icon name="check" size={18} />{/if}{f.name}</button>
        {/each}
      </div>
    {/if}
    <button class="lg-pill sm pri" data-f onclick={send}>{tr('Send invitation')}</button>
  </div>
{:else}
  <p class="inv">{tr('No installed game to invite to.')}</p>
{/if}

<style>
  .inv { display: flex; flex-direction: column; gap: 6px; flex: none; }
  .who { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; max-height: 120px; overflow-y: auto; padding: 4px; }
  .who span { color: var(--dim); }
</style>
