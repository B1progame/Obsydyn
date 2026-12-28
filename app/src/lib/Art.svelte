<script lang="ts">
  // Drawn artwork underneath, real artwork (SteamGridDB, Steam, a launcher's catalog) on top once it
  // has loaded. If every real image fails, the drawn one simply stays.
  import { artUrl, artSoon } from './art'
  import { api } from './api'
  import type { Game, Scene } from './types'
  let { g, scene, pal, seed = 1, pos = '60% 50%', full = false, soon = false }: { g?: Game; scene?: Scene; pal?: [string, string, string, string]; seed?: number; pos?: string; full?: boolean; soon?: boolean } = $props()
  // `soon`: the drawn picture follows a moment later (long grids)
  const now = $derived(soon ? '' : g ? artUrl(g.scene, g.palette, g.seed, full ? 'full' : 'tile') : artUrl(scene ?? 'peaks', pal ?? ['#06070c', '#1b2340', '#3b4a8a', '#9fb4ff'], seed, full ? 'full' : 'tile'))
  let later = $state('')
  $effect(() => { if (soon && g) return artSoon(g.scene, g.palette, g.seed, u => (later = u)) })
  const url = $derived(soon ? later : now)

  // Images to try in turn, as one string: the game list is rebuilt on every scan with new objects but
  // the same addresses, and only a real change of address may start the image over.
  const list = $derived.by(() => {
    const out: string[] = []
    const first = full ? (g?.img?.hero ?? g?.img?.tile) : g?.img?.tile
    if (first) out.push(first)
    // Steam's own art as the fallback for Steam games (a SteamGridDB image can disappear)
    if (g?.source === 'steam' && g.native_id) {
      const st = `https://cdn.cloudflare.steamstatic.com/steam/apps/${g.native_id}/`
      out.push(st + (full ? 'library_hero.jpg' : 'library_600x900_2x.jpg'))
    }
    // the tall cover or the hero is missing for some newer games: then the store header
    for (const u of [...out]) if (u.includes('steamstatic.com')) out.push(u.replace(/[^/]+\.jpg$/, 'header.jpg'))
    return [...new Set(out)].join('\n')
  })
  let at = $state(0)
  let shown = $state('')
  $effect(() => { list; at = 0 })
  const tries = $derived(list ? list.split('\n') : [])
  const real = $derived(tries[at])
  // a portrait Steam cover in a square tile: keep its upper part, where the title art usually is
  const realPos = $derived(!full && real?.includes('library_600x900') ? '50% 18%' : full ? pos : '50% 50%')

  // no cover art (or every image failed): the program's own icon, on a soft blur of its own colours
  const icon = $derived(!real ? g?.img?.icon : undefined)

  /** Marks the image shown when it has loaded, also when the browser already had it. */
  function loaded(img: HTMLImageElement) {
    const ok = () => {
      if (!img.naturalWidth) return
      shown = img.dataset.u ?? ''
      // a background too small for the screen: swapped for the larger or sharpened copy
      const u = img.getAttribute('src') ?? ''
      if (full && img.naturalWidth < 2560 && u.startsWith('https://')) api.artSharp(u).then(d => { if (d && img.getAttribute('src') === u) img.src = d })
    }
    const bad = () => { at += 1 }
    if (img.complete) { img.naturalWidth ? ok() : bad() }
    img.addEventListener('load', ok)
    img.addEventListener('error', bad)
    return { destroy() { img.removeEventListener('load', ok); img.removeEventListener('error', bad) } }
  }
</script>

<div class="art" style:background-image={url ? `url(${url})` : null} style:background-position={pos}>
  {#if icon}
    <div class="ico" class:full style:--i="url({icon})"><img src={icon} alt="" draggable="false" /></div>
  {/if}
  {#if real}
    {#key real}
      <img src={real} data-u={real} alt="" class:on={shown === real} style:object-position={realPos} use:loaded draggable="false" />
    {/key}
  {/if}
</div>

<style>
  /* the radius is repeated on the image itself: a fading (composited) image is not always clipped by a
     rounded parent, which left square corners poking out of tiles */
  .art { position: absolute; inset: 0; background-size: cover; overflow: hidden; border-radius: inherit; }
  img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; opacity: 0; transition: opacity 0.5s ease; border-radius: inherit; }
  img.on { opacity: 1; }
  .ico { position: absolute; inset: 0; display: grid; place-items: center; border-radius: inherit; overflow: hidden; background: #0b0d14; }
  .ico::before { content: ''; position: absolute; inset: -20%; background: var(--i) center / cover; filter: blur(42px) saturate(1.6); opacity: 0.55; }
  .ico::after { content: ''; position: absolute; inset: 0; background: radial-gradient(circle at 50% 42%, transparent 20%, rgba(6, 7, 12, 0.55)); }
  .ico img { position: relative; z-index: 1; width: 46%; height: auto; max-height: 56%; object-fit: contain; opacity: 1; inset: auto; filter: drop-shadow(0 10px 28px rgba(0, 0, 0, 0.5)); border-radius: 0; }
  .ico.full { place-items: center end; padding-right: 14%; }
  .ico.full img { width: 237.6px; max-height: none; }
</style>
