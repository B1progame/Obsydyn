<script lang="ts">
  // The effects as round drawn icons, the own voice first. Plain buttons: keyboard, screen reader and a
  // controller walk them like any other.
  import Icon from "../Icon.svelte";
  import { t } from "../i18n.svelte";
  import { EFFECTS, type Effect } from "../noise/noise";

  let { value, onpick }: { value: Effect; onpick: (e: Effect) => void } = $props();
  const all: Effect[] = ["", ...EFFECTS];
</script>

<div class="voices" role="group" aria-label={t("voice.title")}>
  {#each all as id (id)}
    <button type="button" aria-pressed={value === id} data-voice={id || "normal"} onclick={() => onpick(id)}>
      <Icon name={"v-" + (id || "normal")} /><span>{t("voice." + (id || "normal"))}</span>
    </button>
  {/each}
</div>

<style>
  .voices { display: grid; grid-template-columns: repeat(auto-fill, minmax(max(72px, 4.6rem), 1fr)); gap: 10px 4px; width: 100%; }
  button { display: flex; flex-direction: column; align-items: center; gap: 5px; padding: 2px; background: none; border: 0; border-radius: 14px; color: var(--muted); font: inherit; font-size: 0.72rem; line-height: 1.2; text-align: center; }
  button :global(.ic) { width: 48px; height: 48px; padding: 13px; border-radius: var(--r-full); background: var(--panel-3); box-shadow: var(--shine); color: var(--ink); }
  button[aria-pressed="true"] { color: var(--ink); }
  button[aria-pressed="true"] :global(.ic) { background: var(--ink); color: var(--bg); }
</style>
