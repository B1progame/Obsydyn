<script lang="ts">
  // Which controller this game gets and why, the choice, the test. After a play of a game Obsydyn is
  // unsure about it asks once whether the controller worked. Never during a game.
  import Icon from './Icon.svelte'
  import { api } from './api'
  import { app, openOv, pv, setP, toast, playSecs } from './state.svelte'
  import { btGameKey, BT_GAME } from './ctlfx'
  import { decisionFor, loadInput, psHere, RISK } from './padfx.svelte'
  import { risky, type Why } from './padrule'
  import { tr } from './lang.svelte'
  import type { Game } from './types'
  let { g }: { g: Game } = $props()
  let missing = $state(false)
  const here = $derived(g.installed && (app.platform === 'windows' || app.platform === 'linux') && (psHere() || pv(btGameKey(g.id), '') !== ''))
  $effect(() => { if (here) loadInput(g.id) })
  const d = $derived(decisionFor(g.id))
  const SAYS: Record<Why, string> = {
    'no-pad': 'This game is played with keyboard and mouse.',
    'choice-original': 'You chose the real controller for this game.',
    'choice-bridge': 'You chose the translated controller for this game.',
    protected: 'This game has anti-cheat or online play, so Obsydyn leaves your controller alone.',
    unknown: 'Obsydyn cannot tell whether this game has anti-cheat or online play, so it leaves your controller alone.',
    listed: 'Obsydyn knows this game and gives it the controller it needs.',
    native: 'This game reads your controller itself, so it gets the real one.',
    xinput: 'This game understands only Xbox controllers. Obsydyn translates yours.',
    recomp: 'This game understands only Xbox controllers. Obsydyn translates yours.',
    'bt-full': 'Translated, because Controller over Bluetooth is set to Everything.',
    steam: 'Steam translates your controller for this game.',
    plain: 'This game gets your real controller.',
  }
  const choice = $derived(pv(btGameKey(g.id), ''))
  const label = $derived(BT_GAME.find(c => c[0] === choice)?.[1] ?? 'Automatic')
  const next = () => {
    const v = BT_GAME[(BT_GAME.findIndex(c => c[0] === choice) + 1) % BT_GAME.length][0]
    setP(btGameKey(g.id), v)
    if (v === 'bridge' && risky(d.input)) toast(tr(RISK), 9000, 'pad')
  }
  const ask = $derived(!!d.input && d.why === 'plain' && !choice && g.source !== 'steam' && !d.input.native && d.input.known !== 'real' && !d.input.protected && playSecs(g) > 0 && !app.running.some(r => r.game === g.id) && !pv('padworked:' + g.id, ''))
  const answer = (worked: boolean) => {
    setP('padworked:' + g.id, worked ? 'yes' : 'no')
    if (worked) return
    setP(btGameKey(g.id), 'bridge')
    if (risky(d.input)) toast(tr(RISK), 9000, 'pad')
  }
  $effect(() => { if (here && d.out === 'xbox') api.remapStatus().then(s => (missing = !s.vigem || !s.hidhide)).catch(() => {}) })
</script>

{#if here && d.input}
  <p class="padnote"><Icon name="pad" size={22} />
    <span>{missing && d.out === 'xbox' ? tr(app.platform === 'linux' ? 'Obsydyn has no access to /dev/uinput, so games see your controller unchanged.' : 'This game understands only Xbox controllers. Obsydyn needs ViGEmBus and HidHide to translate yours.') : tr(SAYS[d.why])}{#if choice === 'bridge' && risky(d.input)}&nbsp;{tr(RISK)}{/if}</span>
    <button class="btn sm" data-f onclick={next}>{tr(label)}</button>
    <button class="btn sm" data-f onclick={() => openOv('padtest')}>{tr('Test controller')}</button>
  </p>
  {#if ask}
    <p class="padnote"><span>{tr('Did the controller work?')}</span>
      <button class="btn sm" data-f onclick={() => answer(true)}>{tr('Yes')}</button>
      <button class="btn sm" data-f onclick={() => answer(false)}>{tr('No, translate it')}</button>
    </p>
  {/if}
{/if}

<style>
  .padnote { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin: 0; color: var(--dim); flex-basis: 100%; max-width: 1040px; }
  .padnote span { flex: 0 1 auto; min-width: 260px; max-width: 640px; }
</style>
