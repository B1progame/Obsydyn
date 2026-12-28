<script lang="ts">
  // One message of the open chat: text with its effects, a sticker, media, reactions, or the quiet "deleted"
  // line. It is one focus stop: A, Enter, Y or a right click opens what can be done with it.
  import { tr, tf, raw } from '../lang.svelte'
  import type { Message } from '../online.svelte'
  import { plain } from '../rounds'
  import ChatIcon from './ChatIcon.svelte'
  import BubbleEffect from './web/effects/BubbleEffect.svelte'
  import EffectText from './web/effects/EffectText.svelte'
  import Sticker from './web/stickers/Sticker.svelte'
  import { REACTIONS } from './web/media/payload'
  import { paintPreview } from './web/media/prepare'
  import type { MediaItem } from './web/media/types'
  import { isSticker } from './web/stickers/ids'
  import { reactions } from './rules'
  import { chat, directWorks, load } from './engine.svelte'
  import PlayGame from './PlayGame.svelte'
  import DareCard from './DareCard.svelte'
  import { splitDare } from './web/game/dare'
  import { on } from '../online.svelte'
  import { social } from './social.svelte'

  // `again` counts "Play again" from the message's menu: the sticker or effect is made anew and plays
  let { m, from = '', time, name, again = 0, onmenu, onview, onwebsite }: {
    m: Message; from?: string; again?: number; time: string; name: (user: string) => string
    onmenu: () => void; onview: (i: number) => void; onwebsite: () => void
  } = $props()
  // a bubble effect plays by itself only for what has just arrived, not for each old message one scrolls past
  // svelte-ignore state_referenced_locally
  const fresh = Date.now() - m.at < 8000
  const rx = $derived(reactions(m, name, REACTIONS))
  // a game address of this very website at the end becomes a card
  const dared = $derived(splitDare(m.text ? plain(m.text) : '', on.v?.web ?? ''))
  const words = $derived(dared.text)
  const arrived = $derived(m.status === 'delivered' || !!social.got[m.id])

  const paint = (c: HTMLCanvasElement, item: MediaItem) => { if (item.preview) paintPreview(c, item.preview) }
  function says(item: MediaItem): string {
    const s = chat.states[item.id]
    if (chat.urls[item.id]) return ''
    if (!directWorks()) return tr('Not on this PC')
    if (!s) return item.kind === 'video' ? tr('Load video') : tr('Load photo')
    if (s.phase === 'loading') return tf('Loading {0} %', Math.floor((s.got / s.size) * 100))
    return s.phase === 'connecting' ? tr('Connecting…') : s.phase === 'no_direct' ? tr('No direct connection') : s.phase === 'broken' ? tr('Damaged, try again') : s.phase === 'full' ? tr('No room left') : s.phase === 'done' ? '' : tr('Waiting for the other device')
  }
  function tap(e: Event, item: MediaItem, i: number) {
    e.stopPropagation()
    if (chat.urls[item.id]) onview(i)
    else if (directWorks()) load(m, item)
  }
</script>

{#snippet body()}
  {#if m.text === null}<span class="bad">{tr('This message cannot be decrypted on this PC.')}</span>{:else if words}<span class="words" data-raw><EffectText text={words} ranges={words === m.text ? m.fx?.r : undefined} /></span>{/if}
{/snippet}

{#snippet marks()}
  {#if m.mine}
    <svg class="mark" class:got={arrived} viewBox="0 0 14 14" role="img" aria-label={arrived ? tr('Delivered') : tr('Sent')}><path d={arrived ? 'M2.5 6.4l2.8 2.8L11.1 3M9.6 8.6l.6.6L16 3' : 'M2.5 6.4l2.8 2.8L11.1 3'} /></svg>
  {/if}
{/snippet}

{#if m.gone}
  <div class="gone" class:mine={m.mine}>{tr('Message deleted')}</div>
{:else if m.pg}
  <!-- its own block: Play is a focus stop of its own, the rest (delete, react) through the small button -->
  {#if from}<small class="from" data-raw>{from}</small>{/if}
  <PlayGame game={m.pg} mine={m.mine} />
  <!-- svelte-ignore a11y_click_events_have_key_events: nav.ts turns Enter and the pad's A into a click -->
  <div class="msg bare under" class:mine={m.mine} data-f data-msg={m.id} tabindex="0" role="button" onclick={onmenu}
    {@attach el => { const open = (e: Event) => { e.preventDefault(); onmenu() }; el.addEventListener('options', open); el.addEventListener('contextmenu', open); return () => { el.removeEventListener('options', open); el.removeEventListener('contextmenu', open) } }}>
    <span class="at">{time}{@render marks()}</span>
    {#if rx.length}<span class="rx">{#each rx as x (x.r)}<span title={x.who.join(', ')}><ChatIcon name={x.r} size={14} />{#if x.who.length > 1}<b data-raw>{x.who.length}</b>{/if}</span>{/each}</span>{/if}
  </div>
{:else}
  <!-- svelte-ignore a11y_click_events_have_key_events: nav.ts turns Enter and the pad's A into a click -->
  <div class="msg" class:mine={m.mine} class:bare={!!m.sticker || (!!m.media && !words)} data-f data-msg={m.id} tabindex="0" role="button" onclick={onmenu}
    {@attach el => { const open = (e: Event) => { e.preventDefault(); onmenu() }; el.addEventListener('options', open); el.addEventListener('contextmenu', open); return () => { el.removeEventListener('options', open); el.removeEventListener('contextmenu', open) } }}>
    {#if from}<small class="from" data-raw>{from}</small>{/if}
    {#if isSticker(m.sticker)}
      {#key again}<Sticker id={m.sticker} />{/key}
    {:else}
      {#if m.media}
        <span class="grid" class:one={m.media.length === 1}>
          {#each m.media as item, i (item.id)}
            {@const word = says(item)}
            <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions: with keys and pad through the message's menu -->
            <span class="tile" style:aspect-ratio={m.media.length === 1 ? `${item.w} / ${item.h}` : '1'} style:--w={item.w / item.h} onclick={e => tap(e, item, i)}>
              {#if chat.urls[item.id] && item.kind !== 'video'}<img src={chat.urls[item.id]} alt={tr('Photo')} />
              {:else if chat.urls[item.id]}<video src={chat.urls[item.id]} preload="metadata" muted></video>
              {:else if item.preview}<canvas use:paint={item}></canvas>{/if}
              {#if word}<em>{word}</em>{:else if item.kind === 'video'}<em class="round"><ChatIcon name="play" size={26} /></em>{/if}
            </span>
          {/each}
        </span>
      {/if}
      {#key again}{#if m.fx?.b}<BubbleEffect fx={m.fx.b} mine={m.mine} fresh={fresh || again > 0}>{@render body()}</BubbleEffect>{:else}{@render body()}{/if}{/key}
    {/if}
    <small class="at" data-raw>{time}{@render marks()}</small>
    {#if rx.length}
      <span class="rx">
        {#each rx as x (x.r)}<span title={x.who.join(', ')}><ChatIcon name={x.r} size={17} />{#if x.who.length > 1}<b data-raw>{x.who.length}</b>{/if}</span>{/each}
      </span>
    {/if}
  </div>
  {#if dared.dare}<DareCard dare={dared.dare} />{/if}
  {#if m.media && !directWorks() && m.media.some(i => !chat.urls[i.id])}
    <div class="web" class:mine={m.mine}>
      <small>{tr('This system cannot connect devices directly, so photos and videos stay on the website.')}</small>
      <button class="lg-pill sm quiet" data-f onclick={onwebsite}>{tr('Open the website')}</button>
    </div>
  {/if}
{/if}

<style>
  .mark { width: 15px; height: 13px; margin-left: 6px; vertical-align: -1px; overflow: visible; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; opacity: 0.75; }
  .mark.got { stroke: var(--ac); opacity: 1; }
  .msg { position: relative; flex: none; align-self: flex-start; max-width: 74%; display: flex; flex-direction: column; gap: 4px; padding: 12px 18px; border-radius: 22px 22px 22px 8px; background: rgba(255, 255, 255, 0.09); font-size: 1.125rem; line-height: 1.45; overflow-wrap: anywhere; text-align: left; cursor: pointer; }
  /* the website's effect wraps a whole bubble; here it sits inside one, so it takes the bubble's edges */
  .msg :global(.be .body) { max-width: 100%; }
  .msg :global(.be .rim) { inset: -7px -14px -3px; width: calc(100% + 28px); height: calc(100% + 10px); }
  /* the text keeps its line breaks; the markup around it must not */
  .words { white-space: pre-wrap; }
  .msg.mine { align-self: flex-end; border-radius: 22px 22px 8px 22px; background: color-mix(in srgb, var(--ac) 32%, rgba(255, 255, 255, 0.04)); }
  .msg.bare { background: transparent; padding: 6px; }
  .from, .at { color: var(--faint); font-size: 0.8125rem; }
  .at { align-self: flex-end; }
  .bad { color: var(--faint); font-style: italic; }
  .gone { flex: none; align-self: flex-start; color: var(--faint); font-size: 0.9375rem; font-style: italic; padding: 8px 16px; border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 18px; }
  .gone.mine, .web.mine { align-self: flex-end; }
  .grid { display: grid; grid-template-columns: repeat(2, 150px); gap: 4px; white-space: normal; }
  .grid.one { display: flex; }
  .tile { position: relative; display: block; overflow: hidden; border-radius: 16px; background: rgba(255, 255, 255, 0.07); }
  /* one picture: as large as fits 340 x 260 */
  .one .tile { width: min(340px, calc(260px * var(--w))); min-width: 180px; min-height: 90px; }
  .tile img, .tile video, .tile canvas { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .tile canvas { filter: blur(6px); transform: scale(1.08); }
  .tile em { position: absolute; left: 50%; top: 50%; translate: -50% -50%; width: max-content; max-width: 92%; padding: 7px 14px; border-radius: 99px; background: rgba(8, 10, 16, 0.72); font-style: normal; font-size: 0.875rem; text-align: center; white-space: normal; line-height: 1.3; }
  .tile em.round { padding: 12px; }
  .rx { display: flex; gap: 5px; align-self: flex-start; margin-top: 2px; }
  .msg.mine .rx { align-self: flex-end; }
  .rx > span { display: flex; align-items: center; gap: 4px; padding: 3px 9px; border-radius: 99px; background: rgba(8, 10, 16, 0.55); border: 1px solid rgba(255, 255, 255, 0.12); line-height: 1; }
  .rx b { font-size: 0.8125rem; }
  .web { flex: none; align-self: flex-start; display: flex; flex-direction: column; gap: 8px; align-items: flex-start; max-width: 74%; }
  .web small { color: var(--faint); }
</style>
