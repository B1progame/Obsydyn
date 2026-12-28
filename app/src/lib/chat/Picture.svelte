<script lang="ts">
  // A live picture: a camera or a shared screen. Sound is played by Voice.svelte, so this one is silent.
  import { remote } from './remote.svelte'
  let { stream, mirror = false, label = '' }: { stream: MediaStream; mirror?: boolean; label?: string } = $props()
  function show(node: HTMLVideoElement, s: MediaStream) {
    node.srcObject = s
    node.play().catch(() => {})
    return { update(n: MediaStream) { if (node.srcObject !== n) { node.srcObject = n; node.play().catch(() => {}) } } }
  }
</script>

<!-- svelte-ignore a11y_media_has_caption: a live call, there are no captions -->
{#if 'frames' in stream}
  <img src={remote.frames[stream.id]} class:mirror alt={label} />
{:else}
  <video use:show={stream} autoplay playsinline muted class:mirror aria-label={label}></video>
{/if}

<style>
  video, img { width: 100%; height: 100%; object-fit: contain; border-radius: 18px; background: rgba(0, 0, 0, 0.35); }
  .mirror { transform: scaleX(-1); }
</style>
