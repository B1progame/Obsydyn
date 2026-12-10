<script lang="ts">
  // Drawn artwork underneath, real artwork (SteamGridDB, Steam, a launcher's catalog) on top once it
  // has loaded. If every real image fails, the drawn one simply stays.
  import { artUrl } from './art'
  import type { Game, Scene } from './types'
  let { g, scene, pal, seed = 1, pos = '60% 50%', full = false }: { g?: Game; scene?: Scene; pal?: [string, string, string, string]; seed?: number; pos?: string; full?: boolean } = $props()
  const url = $derived(g ? artUrl(g.scene, g.palette, g.seed, full ? 'full' : 'tile') : artUrl(scene ?? 'peaks', pal ?? ['#06070c', '#1b2340', '#3b4a8a', '#9fb4ff'], seed, full ? 'full' : 'tile'))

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

  /** Marks the image shown when it has loaded, also when the browser already had it. */
  function loaded(img: HTMLImageElement) {
    const ok = () => { if (img.naturalWidth) shown = img.src }
    const bad = () => { at += 1 }
    if (img.complete) { img.naturalWidth ? ok() : bad() }
    img.addEventListener('load', ok)
    img.addEventListener('error', bad)
    return { destroy() { img.removeEventListener('load', ok); img.removeEventListener('error', bad) } }
  }
</script>

<div class="art" style:background-image="url({url})" style:background-position={pos}>
  {#if real}
    {#key real}
      <img src={real} alt="" class:on={shown === real} style:object-position={realPos} use:loaded draggable="false" />
    {/key}
  {/if}
</div>

<style>
  /* the radius is repeated on the image itself: a fading (composited) image is not always clipped by a
     rounded parent, which left square corners poking out of tiles */
  .art { position: absolute; inset: 0; background-size: cover; overflow: hidden; border-radius: inherit; }
  img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; opacity: 0; transition: opacity 0.5s ease; border-radius: inherit; }
  img.on { opacity: 1; }
</style>
