<script lang="ts">
  let { stream, muted = false, mirror = false, shared = false, label = "" }: { stream: MediaStream; muted?: boolean; mirror?: boolean; shared?: boolean; label?: string } = $props();
  function attach(node: HTMLVideoElement, s: MediaStream) {
    node.srcObject = s;
    node.play().catch(() => {});
    return { update(n: MediaStream) { if (node.srcObject !== n) { node.srcObject = n; node.play().catch(() => {}); } } };
  }
</script>
<!-- live call picture, there are no captions to add -->
<!-- svelte-ignore a11y_media_has_caption -->
<video use:attach={stream} autoplay playsinline {muted} class:mirror class:shared aria-label={label}></video>
