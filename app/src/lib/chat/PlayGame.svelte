<script lang="ts">
  // A game somebody named: my own copy, started the normal way (controller, parents' lock and time limits all
  // apply). Not installed: its page; not in the library: the store search. Only a press does anything.
  import { tr } from '../lang.svelte'
  import { app, openGame, playGame } from '../state.svelte'
  import { openOv } from '../state.svelte'
  import { find } from '../storedata.svelte'
  import Art from '../Art.svelte'
  import { initials, matchGame, type PlayGame } from './playgame'
  import { messagePic } from './web/media/payload'

  let { game, mine = false }: { game: PlayGame; mine?: boolean } = $props()
  /** the cover the sender put into the message, for a game this PC has no picture of */
  const inside = $derived(messagePic(game.p))
  const picture = $derived(inside ? 'data:image/jpeg;base64,' + inside : '')
  const own = $derived(matchGame(app.games, game))
  const line = $derived(!own?.installed ? tr('Not on your PC') : app.running.some(r => r.game === own.id) ? tr('Playing now') : tr('On your PC'))

  function play() {
    if (own?.installed) playGame(own)
    else if (own) openGame(own)
    else { find.genre = ''; find.term = game.n; openOv('storefind') }
  }
</script>

<div class="playcard" class:mine>
  <span class="cover">{#if own}<Art g={own} />{:else if picture}<img src={picture} alt="" draggable="false" />{:else}<b aria-hidden="true">{initials(game.n)}</b>{/if}</span>
  <span class="words"><b data-raw>{game.n}</b><small>{line}</small></span>
  <button class="lg-pill sm pri" data-f onclick={play}>{tr('Play')}</button>
</div>

<style>
  .playcard { flex: none; align-self: flex-start; display: flex; align-items: center; gap: 16px; width: min(460px, 90%); padding: 10px 14px 10px 10px; border-radius: 22px; background: rgba(8, 9, 24, 0.45); box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.14); text-align: left; }
  .playcard.mine { align-self: flex-end; }
  .cover { position: relative; flex: none; width: 72px; height: 72px; border-radius: 14px; overflow: hidden; display: grid; place-items: center; background: linear-gradient(150deg, rgba(255, 255, 255, 0.16), rgba(255, 255, 255, 0.04)); font-size: 1.25rem; }
  .cover img { width: 100%; height: 100%; object-fit: cover; }
  .words { display: grid; gap: 2px; flex: 1; min-width: 0; overflow-wrap: anywhere; font-size: 1.0625rem; }
  .words small { color: var(--dim); font-size: 0.875rem; }
</style>
