<script lang="ts">
  // The sound of a party lives here, outside the pages: leaving the party page must not make it silent.
  import { party } from "./party.svelte";
  import { app } from "./state.svelte";
  import { listen } from "./speaking.svelte";
  import Sound from "./Sound.svelte";

  const remote = $derived(Object.entries(party.streams).flatMap(([user, streams]) => streams.map((stream) => ({ user, stream }))));

  function watch(_: Element, v: { user: string; stream: MediaStream }) {
    let stop = listen(v.user, v.stream);
    const added = () => { stop(); stop = listen(v.user, v.stream); };
    v.stream.addEventListener("addtrack", added);
    return { destroy() { v.stream.removeEventListener("addtrack", added); stop(); } };
  }

  $effect(() => {
    if (party.local && !party.muted && app.user) return listen(app.user.id, party.local);
  });
</script>

{#each remote as v (v.stream.id)}<span hidden use:watch={v}><Sound stream={v.stream} muted={app.demo} /></span>{/each}
