<script module lang="ts">
  import { api } from './api'
  import { steamIdOf } from './steamid'
  import { pv } from './state.svelte'
  import type { Game } from './types'
  // trailers asked once per game and session (their addresses carry tokens that expire)
  const known = new Map<string, string | null>()
  export async function trailerFor(x: Game): Promise<string | null> {
    if (known.has(x.id)) return known.get(x.id) ?? null
    let url: string | null = null
    // Steam's own trailer first, YouTube (through yt-dlp) when Steam has none; or the other way round
    const steam = async () => { const appid = await steamIdOf(x); return appid ? api.steamTrailer(String(appid)) : null }
    const yt = () => api.youtubeTrailer(x.title.replace(/[™®©]/g, ''))
    const order = pv('trailer_src', 'steam') === 'youtube' ? [yt, steam] : [steam, yt]
    for (const f of order) { try { url = await f() } catch { url = null } if (url) break }
    known.set(x.id, url)
    return url
  }
</script>

<script lang="ts">
  // The Home background behind the selected game, in the mode chosen under Settings, Look:
  // still art, slow motion, the game's own trailer (muted, looping) or a living scene (a slow camera
  // push with a moving light and drifting dust).
  import Art from './Art.svelte'
  import { app } from './state.svelte'
  // `live`: false for a picture that is being faded away, its trailer stops at once
  let { g, mode, live = true, onended = undefined }: { g: Game; mode: string; live?: boolean; onended?: () => void } = $props()

  let video = $state<HTMLVideoElement | null>(null)
  let playing = $state(false)

  $effect(() => {
    if (mode !== 'trailer' || !live || app.offline || !video) return
    const el = video
    const game = g
    let hls: { destroy(): void } | null = null
    let gone = false
    playing = false
    // only once the game has stayed selected for a moment: scrolling past games starts nothing
    const t = setTimeout(async () => {
      const url = await trailerFor(game)
      if (gone || !url) return
      el.oncanplay = () => { if (!gone) el.play().then(() => (playing = true)).catch(() => {}) }
      if (url.includes('.m3u8') && !el.canPlayType('application/vnd.apple.mpegurl')) {
        const { default: Hls } = await import('hls.js')
        if (gone || !Hls.isSupported()) return
        const h = new Hls({ capLevelToPlayerSize: true, maxBufferLength: 20 })
        h.loadSource(url)
        h.attachMedia(el)
        hls = h
      } else el.src = url
    }, 1800)
    return () => {
      gone = true
      clearTimeout(t)
      hls?.destroy()
      el.oncanplay = null
      el.pause()
      el.removeAttribute('src')
      el.load()
      playing = false
    }
  })
</script>

<div class="bd" data-mode={mode}>
  <!-- with the game's logo drawn on top, a logo painted into the left of its wide art is moved out of view -->
  <div class="layer art"><Art {g} pos={g.img?.logo ? '85% 45%' : '60% 45%'} full /></div>
  {#if mode === 'scene'}
    <div class="rays"></div>
    <div class="dust a"></div>
    <div class="dust b"></div>
  {/if}
  {#if mode === 'trailer'}
    <!-- svelte-ignore a11y_media_has_caption -->
    <video bind:this={video} class:on={playing} muted loop={!onended} playsinline disablepictureinpicture onended={() => { if (live) onended?.() }}></video>
  {/if}
</div>

<style>
  .bd { position: absolute; inset: 0; overflow: hidden; }
  .layer { position: absolute; inset: -3%; }
  [data-mode='drift'] .art { animation: drift 38s ease-in-out infinite alternate; }
  @keyframes drift { from { transform: scale(1.02) translate(0, 0); } to { transform: scale(1.1) translate(-1.2%, 0.8%); } }

  video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; opacity: 0; transition: opacity 1.6s ease; }
  video.on { opacity: 1; }

  /* living scene: the art in two depths moving against each other, a slow light sweep and drifting dust */
  [data-mode='scene'] .art { animation: push 34s ease-in-out infinite alternate; }
  @keyframes push { from { transform: scale(1.04) translate(-0.8%, 0.4%) rotate(-0.3deg); } to { transform: scale(1.14) translate(1.6%, -0.8%) rotate(0.3deg); } }
  .rays { position: absolute; inset: -40%; background: conic-gradient(from 200deg at 70% 10%, transparent 0deg, rgba(255, 244, 220, 0.09) 12deg, transparent 26deg, rgba(255, 244, 220, 0.06) 40deg, transparent 58deg); mix-blend-mode: screen; animation: sweep 24s ease-in-out infinite alternate; }
  @keyframes sweep { from { transform: rotate(-6deg); opacity: 0.5; } to { transform: rotate(8deg); opacity: 1; } }
  .dust { position: absolute; inset: -10%; background-image: radial-gradient(circle, rgba(255, 255, 255, 0.55) 1px, transparent 1.6px); background-size: 140px 140px; opacity: 0.35; mix-blend-mode: screen; }
  .dust.a { animation: rise 60s linear infinite; }
  .dust.b { background-size: 230px 230px; opacity: 0.22; animation: rise 95s linear infinite reverse; filter: blur(1px); }
  @keyframes rise { from { transform: translate(0, 0); } to { transform: translate(-140px, -420px); } }
</style>
