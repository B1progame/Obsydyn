<script lang="ts">
  import Avatar from "./Avatar.svelte";
  import Icon from "./Icon.svelte";
  import type { Person } from "./state.svelte";
  let { people, chosen = $bindable([]), max = 99 }: { people: Person[]; chosen?: string[]; max?: number } = $props();
  const toggle = (id: string) => (chosen = chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);
</script>
<div class="picker">
  {#each people.filter((p) => !(p as { blocked?: boolean }).blocked) as p (p.id)}
    <button type="button" class="chip-person" aria-pressed={chosen.includes(p.id)} disabled={!chosen.includes(p.id) && chosen.length >= max} onclick={() => toggle(p.id)}>
      <Avatar name={p.displayName} id={p.id} size={28} />{p.displayName}
      {#if chosen.includes(p.id)}<Icon name="check" />{/if}
    </button>
  {/each}
</div>
