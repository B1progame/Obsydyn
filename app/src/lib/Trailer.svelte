<script lang="ts">
  // A muted, looping trailer that fades in over its picture once it can play. Steam's trailers are
  // HLS streams, played with hls.js where the webview cannot play them itself.
  import { app } from './state.svelte'
  let { src = null, poster = '', delay = 1200, sound = false, volume = 1, loop = true, onplay, onended }: { src?: string | null; poster?: string; delay?: number; sound?: boolean; volume?: number; loop?: boolean; onplay?: () => void; onended?: () => void } = $props()
  let video = $state<HTMLVideoElement | null>(null)
  let playing = $state(false)

  $effect(() => {
    const el = video, url = src
    if (!el || !url || app.offline) return
    let hls: { destroy(): void } | null = null
    let gone = false
    playing = false
    const t = setTimeout(async () => {
      if (gone) return
      el.oncanplay = () => { if (!gone) el.play().then(() => { if (!playing) onplay?.(); playing = true }).catch(() => {}) }
      if (url.includes('.m3u8') && !el.canPlayType('application/vnd.apple.mpegurl')) {
        const { default: Hls } = await import('hls.js')
        if (gone || !Hls.isSupported()) return
        const h = new Hls({ capLevelToPlayerSize: true, maxBufferLength: 20 })
        h.loadSource(url); h.attachMedia(el); hls = h
      } else el.src = url
    }, delay)
    return () => { gone = true; clearTimeout(t); hls?.destroy(); el.oncanplay = null; el.pause(); el.removeAttribute('src'); el.load(); playing = false }
  })
  $effect(() => { if (video) video.muted = !sound })
  $effect(() => { if (video) video.volume = Math.max(0, Math.min(1, volume)) })
</script>

<div class="tr">
  {#if poster}<img src={poster} alt="" draggable="false" />{/if}
  <!-- svelte-ignore a11y_media_has_caption -->
  <video bind:this={video} class:on={playing} muted {loop} playsinline disablepictureinpicture onended={() => onended?.()}></video>
</div>

<style>
  .tr { position: absolute; inset: 0; overflow: hidden; border-radius: inherit; }
  img, video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  video { opacity: 0; transition: opacity 1.2s ease; }
  video.on { opacity: 1; }
</style>
