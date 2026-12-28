<script lang="ts">
  // The media of one message, full screen. Everything is a button: arrows, play, close.
  import { tr, tf } from '../lang.svelte'
  import type { Message } from '../online.svelte'
  import ChatIcon from './ChatIcon.svelte'
  import { chat } from './engine.svelte'

  let { m, at = $bindable(), onclose }: { m: Message; at: number; onclose: () => void } = $props()
  const list = $derived((m.media ?? []).filter(i => chat.urls[i.id]))
  const item = $derived(list[Math.min(at, list.length - 1)])
  let video = $state<HTMLVideoElement>()
  let playing = $state(false)
  const toggle = () => { if (video?.paused) void video.play(); else video?.pause() }
  const step = (d: number) => (at = (Math.min(at, list.length - 1) + d + list.length) % list.length)
</script>

<div class="view" data-ov>
  {#if item}
    {#if item.kind === 'video'}
      <!-- svelte-ignore a11y_media_has_caption -->
      <video bind:this={video} src={chat.urls[item.id]} controls playsinline autoplay onplay={() => (playing = true)} onpause={() => (playing = false)}></video>
    {:else}<img src={chat.urls[item.id]} alt={tr('Photo')} />{/if}
  {/if}
  <div class="bar">
    {#if list.length > 1}<button class="lg-pill sm" data-f onclick={() => step(-1)}>{tr('Previous')}</button><span data-raw>{tf('{0} of {1}', Math.min(at, list.length - 1) + 1, list.length)}</span><button class="lg-pill sm" data-f onclick={() => step(1)}>{tr('Next')}</button>{/if}
    {#if item?.kind === 'video'}<button class="lg-pill sm" data-f onclick={toggle}><ChatIcon name="play" size={18} />{playing ? tr('Pause') : tr('Play')}</button>{/if}
    <button class="lg-pill sm pri" data-f data-default onclick={onclose}>{tr('Close')}</button>
  </div>
</div>

<style>
  .view { position: absolute; inset: 0; z-index: 90; background: #000; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 16px; padding: 24px; box-sizing: border-box; }
  img, video { flex: 1; min-height: 0; max-width: 100%; width: 100%; object-fit: contain; }
  .bar { display: flex; align-items: center; gap: 12px; }
</style>
