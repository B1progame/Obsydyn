<script module lang="ts">
  // streams the browser refused to start on its own; one tap starts them all
  export const stuck = $state({ list: [] as HTMLAudioElement[] });
  export function unstick() { for (const el of stuck.list.splice(0)) el.play().catch(() => stuck.list.push(el)); }
</script>

<script lang="ts">
  let { stream, muted = false }: { stream: MediaStream; muted?: boolean } = $props();
  function play(node: HTMLAudioElement, s: MediaStream) {
    const start = () => node.play().catch(() => { if (!stuck.list.includes(node)) stuck.list.push(node); });
    node.srcObject = s;
    start();
    s.addEventListener("addtrack", start);
    // a phone pauses the sound when another app or the lock screen takes over: start it again on return
    const back = () => { if (document.visibilityState === "visible" && node.paused) start(); };
    document.addEventListener("visibilitychange", back);
    return { destroy() { document.removeEventListener("visibilitychange", back); s.removeEventListener("addtrack", start); stuck.list = stuck.list.filter((x) => x !== node); node.srcObject = null; } };
  }
</script>

<audio use:play={stream} autoplay {muted}></audio>
