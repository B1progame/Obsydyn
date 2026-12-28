<script lang="ts">
  // The sound of one person: their volume, on the chosen loudspeaker. Lives in the call layer, outside the pages.
  import { prefs } from './calls.svelte'
  let { stream, user }: { stream: MediaStream; user: string } = $props()
  function play(node: HTMLAudioElement, s: MediaStream) {
    node.srcObject = s
    node.play().catch(() => {})
    return { update(n: MediaStream) { if (node.srcObject !== n) { node.srcObject = n; node.play().catch(() => {}) } } }
  }
  let el: HTMLAudioElement | undefined = $state()
  $effect(() => { if (el) el.volume = prefs.volume[user] ?? 1 })
  $effect(() => { (el as (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }) | undefined)?.setSinkId?.(prefs.speaker).catch(() => {}) })
</script>

<audio bind:this={el} use:play={stream} autoplay></audio>
