<script lang="ts">
  import { tr } from '../lang.svelte'
  import { onMount } from 'svelte'

  let { onphoto, onclose }: { onphoto: (f: Blob) => void; onclose: () => void } = $props()
  let video = $state<HTMLVideoElement>()
  let stream: MediaStream | null = null
  let failed = $state(false), ready = $state(false)

  onMount(() => {
    let gone = false
    navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 } } }).then(s => {
      if (gone) return s.getTracks().forEach(t => t.stop())
      stream = s; if (video) { video.srcObject = s; void video.play() }
    }, () => (failed = true))
    return () => { gone = true; stream?.getTracks().forEach(t => t.stop()) }
  })
  function take() {
    if (!video?.videoWidth) return
    const c = Object.assign(document.createElement('canvas'), { width: video.videoWidth, height: video.videoHeight })
    c.getContext('2d')!.drawImage(video, 0, 0)
    c.toBlob(b => { if (b) onphoto(b) }, 'image/jpeg', 0.92)
  }
</script>

{#if failed}<p>{tr('The camera cannot be used here.')}</p>
{:else}
  <!-- svelte-ignore a11y_media_has_caption -->
  <video bind:this={video} playsinline muted onloadeddata={() => (ready = true)}></video>
{/if}
<div class="row">
  <button class="lg-pill" data-f onclick={onclose}>{tr('Back')}</button>
  {#if !failed}<button class="lg-pill pri" data-f data-default disabled={!ready} onclick={take}>{tr('Take photo')}</button>{/if}
</div>

<style>
  video { width: 100%; max-height: 420px; border-radius: 20px; background: #000; }
  .row { display: flex; gap: 12px; justify-content: flex-end; }
  p { margin: 0; color: var(--dim); }
</style>
