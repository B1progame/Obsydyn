<!-- Effects for the next message: the website's text, bubble and screen effects in its three groups. What has the
     focus is shown at once in the preview; A takes it or leaves it again. LB and RB change the group. -->
<script lang="ts">
  import { onMount, tick } from 'svelte'
  import { tr } from '../lang.svelte'
  import { focusFirst, shoulderHook } from '../nav'
  import BubbleEffect from './web/effects/BubbleEffect.svelte'
  import EffectText from './web/effects/EffectText.svelte'
  import ScreenEffect from './web/effects/ScreenEffect.svelte'
  import { BUBBLE, SCREEN, STYLE, TEXT, isStyle, type BubbleFx, type Range, type ScreenFx, type TextFx } from './web/effects/model'
  import { mt } from './web/media/medialang'
  import { calm } from './web/ui.svelte'

  let { draft, text = $bindable(), bubble = $bindable(), screen = $bindable() }: { draft: string; text: TextFx[]; bubble: BubbleFx | ''; screen: ScreenFx | '' } = $props()
  const TABS = ['text', 'bubble', 'screen'] as const
  type Tab = (typeof TABS)[number]
  let tab = $state<Tab>('text')
  // what has the focus: '' is "None"; null while the focus is on something that is not an effect
  let at = $state<string | null>(null), done = $state('')
  const still = calm()
  const sample = $derived(draft.trim() || tr('This is how it looks'))

  // one movement and any of the four styles; a second press takes it away again
  const pickText = (f: TextFx) => (text = text.includes(f) ? text.filter(x => x !== f) : [...(isStyle(f) ? text : text.filter(isStyle)), f])
  const shownText = $derived<TextFx[]>(tab === 'text' && at && !text.includes(at as TextFx) ? [...(isStyle(at as TextFx) ? text : text.filter(isStyle)), at as TextFx] : text)
  const shownBubble = $derived((tab === 'bubble' && at !== null ? at : bubble) as BubbleFx | '')
  const shownScreen = $derived((tab === 'screen' && at !== null ? at : screen) as ScreenFx | '')
  const ranges = $derived(shownText.map((f): Range => [0, sample.length, f]))
  const round = $derived(shownText.join() + '|' + shownBubble)

  async function change(d: number) {
    tab = TABS[(TABS.indexOf(tab) + d + TABS.length) % TABS.length]
    at = null
    await tick()
    focusFirst('.fxopt')
  }
  const see = (f: string) => { at = f; if (tab === 'screen') done = '' }
  onMount(() => {
    const before = shoulderHook.fn, over = shoulderHook.over
    shoulderHook.fn = d => { change(d); return true }
    shoulderHook.over = true
    tick().then(() => focusFirst('.fxopt'))
    return () => { shoulderHook.fn = before; shoulderHook.over = over }
  })
</script>

{#snippet opt(f: string, name: string, on: boolean, press: () => void)}
  <button class="lg-pill sm fxopt {isStyle(f as TextFx) ? f : ''}" class:quiet={!on} class:pri={on} data-f aria-pressed={on} onfocus={() => see(f)} onpointerenter={() => see(f)} onclick={press}>{name}</button>
{/snippet}

<div class="preview">
  {#key round}
    {#if shownBubble}
      <BubbleEffect fx={shownBubble} mine fresh={!still}><p class="bubble mine"><EffectText text={sample} {ranges} /></p></BubbleEffect>
    {:else}<p class="bubble mine"><EffectText text={sample} {ranges} /></p>{/if}
  {/key}
  {#if shownScreen && done !== shownScreen}{#key shownScreen}<ScreenEffect fx={shownScreen} text={sample} ondone={() => (done = shownScreen)} />{/key}{/if}
</div>

<div class="fxrow" role="group">
  {#each TABS as x (x)}
    <button class="lg-pill sm" class:quiet={tab !== x} class:pri={tab === x} data-f aria-pressed={tab === x} onfocus={() => (at = null)} onclick={() => { tab = x; at = null }}>{mt('fx.' + x)}</button>
  {/each}
</div>

{#if tab === 'text'}
  <div class="fxrow">{#each STYLE as f (f)}{@render opt(f, mt('fx.' + f), text.includes(f), () => pickText(f))}{/each}</div>
  <div class="fxgrid">{#each TEXT as f (f)}{@render opt(f, mt('fx.' + f), text.includes(f), () => pickText(f))}{/each}</div>
{:else if tab === 'bubble'}
  <div class="fxgrid">
    {@render opt('', mt('fx.none'), !bubble, () => (bubble = ''))}
    {#each BUBBLE as f (f)}{@render opt(f, mt('fx.' + f), bubble === f, () => (bubble = f))}{/each}
  </div>
{:else}
  <div class="fxgrid">
    {@render opt('', mt('fx.none'), !screen, () => (screen = ''))}
    {#each SCREEN as f (f)}{@render opt(f, mt('fx.' + f), screen === f, () => (screen = f))}{/each}
  </div>
{/if}
<div class="hint">{still && tab === 'screen' ? tr('While less motion is on, screen effects stand still or are left out.') : tr('Move onto an effect to see it.')}</div>

<style>
  /* the transform keeps the screen effect (position: fixed on the website) inside the preview */
  .preview { position: relative; transform: translateZ(0); overflow: hidden; display: flex; justify-content: flex-end; align-items: center; height: 170px; flex: none; padding: 12px 24px; border-radius: 22px; background: rgba(0, 0, 0, 0.34); }
  .preview .bubble { max-width: 640px; max-height: 140px; overflow: hidden; margin: 0; padding: 12px 18px; border-radius: 22px; background: color-mix(in srgb, var(--ac) 32%, rgba(255, 255, 255, 0.04)); font-size: 1.125rem; white-space: pre-wrap; overflow-wrap: anywhere; }
  .fxrow { display: flex; gap: 8px; }
  .fxrow > button { flex: 1; min-width: 0; }
  .fxgrid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 8px; }
  .fxopt { min-width: 0; justify-content: center; white-space: normal; line-height: 1.2; text-align: center; }
  .fxopt.b { font-weight: 800; }
  .fxopt.i { font-style: italic; }
  .fxopt.u { text-decoration: underline; }
  .fxopt.s { text-decoration: line-through; }
  .hint { color: var(--faint); font-size: 0.875rem; }
</style>
