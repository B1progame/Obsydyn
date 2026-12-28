<script lang="ts">
  // A muted, looping trailer that fades in over its picture once it can play. Steam's trailers are
  // HLS streams, played with hls.js where the webview cannot play them itself.
  import { app } from './state.svelte'
  import { tr } from './lang.svelte'
  let { src = null, poster = '', delay = 1200, sound = false, volume = 1, loop = true, control = true, onplay, onended }: { src?: string | null; poster?: string; delay?: number; sound?: boolean; volume?: number; loop?: boolean; control?: boolean; onplay?: () => void; onended?: () => void } = $props()
  let video = $state<HTMLVideoElement | null>(null)
  let playing = $state(false)
  // set when the person pauses: the trailer then stays still until they start it again
  let held = $state(false)
  let failed = $state(false)

  $effect(() => {
    const el = video, url = src
    if (!el || !url || app.offline) return
    let hls: { destroy(): void } | null = null
    let gone = false, told = false
    playing = false; failed = false; held = false
    const t = setTimeout(async () => {
      if (gone) return
      el.onerror = () => { if (!gone) { failed = true; playing = false } }
      el.oncanplay = () => { if (!gone && !held) el.play().then(() => { if (!told) { told = true; onplay?.() } }, () => {}) }
      // many trailers open on a black lead-in: the picture stays until the film is under way
      el.ontimeupdate = () => { if (!gone && !playing && el.currentTime > 1) playing = true }
      if (url.includes('.m3u8') && !el.canPlayType('application/vnd.apple.mpegurl')) {
        const { default: Hls } = await import('hls.js')
        if (gone || !Hls.isSupported()) return
        const h = new Hls({ capLevelToPlayerSize: true, maxBufferLength: 20 })
        h.loadSource(url); h.attachMedia(el); hls = h
      } else el.src = url
    }, delay)
    return () => { gone = true; clearTimeout(t); hls?.destroy(); el.oncanplay = null; el.ontimeupdate = null; el.onerror = null; el.pause(); el.removeAttribute('src'); el.load(); playing = false }
  })
  function toggle() { if (!video || failed) return; if (video.paused) { held = false; video.play().then(() => { playing = true }).catch(() => {}) } else { held = true; video.pause() } }
  $effect(() => { if (video) video.muted = !sound })
  $effect(() => { if (video) video.volume = Math.max(0, Math.min(1, volume)) })
</script>

<div class="tr">
  {#if poster}<img src={poster} alt="" draggable="false" />{/if}
  <!-- svelte-ignore a11y_media_has_caption -->
  <video bind:this={video} class:on={playing} muted {loop} playsinline disablepictureinpicture onended={() => onended?.()}></video>
  {#if control && playing || control && held}
    <button class="tg" data-f type="button" onclick={toggle} aria-label={held ? tr('Play trailer') : tr('Pause trailer')}>
      {#if held}<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M8 5.5v13l11-6.5z" /></svg>
      {:else}<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><rect x="6.5" y="5" width="4" height="14" rx="1" /><rect x="13.5" y="5" width="4" height="14" rx="1" /></svg>{/if}
    </button>
  {/if}
</div>

<style>
  .tr { position: absolute; inset: 0; overflow: hidden; border-radius: inherit; }
  img, video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  video { opacity: 0; transition: opacity 1.2s ease; }
  video.on { opacity: 1; }
  .tg { position: absolute; right: 12px; bottom: 12px; width: 36px; height: 36px; border-radius: 50%; display: grid; place-items: center; border: 1px solid rgba(255, 255, 255, 0.16); background: rgba(20, 20, 22, 0.55); color: rgba(255, 255, 255, 0.9); cursor: pointer; opacity: 0; transition: opacity 0.3s ease, transform 0.3s cubic-bezier(0.3, 1.3, 0.5, 1); -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px); }
  .tr:hover .tg, .tg:focus-visible { opacity: 1; }
  .tg:hover { transform: scale(1.06); }
  @media (prefers-reduced-motion: reduce) { .tg { transition: none; } }
</style>
