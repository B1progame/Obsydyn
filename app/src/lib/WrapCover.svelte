<script lang="ts">
  // A game's picture in a box of any shape. A picture that already has the box's shape fills it (cropped a little);
  // a wide or square one is never cut: it is fitted whole over a blurred fill of itself, so no logo or title is lost.
  import Art from './Art.svelte'
  import type { Game } from './types'
  let { g, ratio = 2 / 3 }: { g: Game; ratio?: number } = $props()
  const src = $derived(g.img?.tile ?? g.img?.hero)
  let nat = $state(0)
  $effect(() => {
    const u = src
    nat = 0
    if (!u) return
    const im = new Image()
    im.onload = () => { nat = im.naturalWidth / Math.max(1, im.naturalHeight) }
    im.src = u
  })
  const fit = $derived(nat > 0 && (nat / ratio > 1.22 || nat / ratio < 0.8))
</script>

<div class="wc">
  <Art {g} />
  {#if fit && src}
    <img class="bl" src={src} alt="" aria-hidden="true" draggable="false" />
    <img class="im" src={src} alt="" draggable="false" />
  {/if}
</div>

<style>
  .wc { position: absolute; inset: 0; border-radius: inherit; overflow: hidden; background: #0a0c14; }
  .bl, .im { position: absolute; inset: 0; width: 100%; height: 100%; border-radius: inherit; }
  .bl { object-fit: cover; filter: blur(18px) saturate(1.4) brightness(0.7); transform: scale(1.25); }
  .im { object-fit: contain; }
</style>
