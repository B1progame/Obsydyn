<script lang="ts">
  // A picture from GitHub as wallpaper, darkened far enough that text stays readable.
  import { pv } from './state.svelte'
  import { brightLevel, wallDim } from './wallcontrast'
  import { wallApi } from './wallnet.svelte'
  let { id }: { id: string } = $props()
  let src = $state(''), lum = $state(1)
  $effect(() => {
    const want = id
    wallApi.image(want, false).then(async u => {
      const img = new Image(); img.src = u; await img.decode()
      const c = document.createElement('canvas'); c.width = 64; c.height = 36
      const x = c.getContext('2d')!; x.drawImage(img, 0, 0, 64, 36)
      if (want === id) { lum = brightLevel(x.getImageData(0, 0, 64, 36).data); src = u }
    }).catch(() => { if (want === id) src = '' })
  })
</script>

<div class="own" aria-hidden="true">
  {#if src}<img {src} alt="" />{/if}
  <div class="dim" style:opacity={Math.max(0, wallDim(parseFloat(pv('wall_dim', '0.3')), lum))}></div>
</div>

<style>
  .own, img, .dim { position: absolute; inset: 0; }
  img { width: 100%; height: 100%; object-fit: cover; animation: in 0.6s ease; }
  .dim { background: #000; transition: opacity 0.4s; }
  @keyframes in { from { opacity: 0; } }
</style>
