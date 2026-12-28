<script lang="ts">
  import { untrack } from "svelte";
  import Avatar from "./Avatar.svelte";
  import Icon from "./Icon.svelte";
  import { call } from "./call.svelte";
  import { party } from "./party.svelte";
  import { clearEnd, end } from "./endcard.svelte";
  import { t } from "./i18n.svelte";

  const clock = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

  // a new call takes the screen at once
  $effect(() => { if (call.phase !== "idle") untrack(() => { if (end.shown?.kind === "call") clearEnd(); }); });

  // a new seat at a party does the same
  $effect(() => { if (party.id) untrack(() => { if (end.shown?.kind === "party") clearEnd(); }); });
</script>

{#if end.shown}
  {#key end.shown.n}
    <div class="ended" role="status" style="--x:{end.shown.x}px; --y:{end.shown.y}px">
      <div class="ended-tile">
        {#if end.shown.kind === "call"}<Avatar name={end.shown.name} id={end.shown.id} size={132} />
        {:else}<span class="ended-gem"><Icon name="party" /></span>{/if}
      </div>
      <div class="ended-text">
        <strong>{end.shown.name}</strong>
        <span>{t(end.shown.kind === "call" ? "call.ended" : "party.ended")}</span>
        {#if end.shown.seconds}<span class="ended-time">{clock(end.shown.seconds)}</span>{/if}
      </div>
    </div>
  {/key}
{/if}

<style>
  .ended { position: fixed; inset: 0; z-index: 50; pointer-events: none; }
  .ended::before { content: ""; position: absolute; inset: 0; background: radial-gradient(90% 60% at 50% 40%, color-mix(in srgb, var(--accent) 16%, transparent), transparent 70%), rgba(0, 0, 0, 0.9); animation: dim 1.6s var(--ease) both; }
  .ended-tile { position: absolute; left: calc(50% - 66px); top: calc(42% - 66px); width: 132px; height: 132px; display: grid; place-items: center; animation: fold 1.6s cubic-bezier(0.5, 0, 0.2, 1) both; }
  .ended-gem { display: grid; place-items: center; width: 132px; height: 132px; border-radius: 40px; background: var(--pane-solid); box-shadow: var(--shine), var(--lift); }
  .ended-gem :global(.ic) { width: 56px; height: 56px; }
  .ended-text { position: absolute; left: 16px; right: 16px; top: calc(42% + 92px); display: grid; justify-items: center; gap: 4px; text-align: center; color: var(--muted); animation: say 1.6s var(--ease) both; }
  .ended-text strong { font-size: 1.5rem; color: var(--ink); max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ended-time { font-variant-numeric: tabular-nums; }
  @keyframes fold {
    0% { transform: none; opacity: 1; }
    14% { transform: scale(0.92); }
    66% { transform: scale(0.9); opacity: 1; }
    100% { transform: translate(var(--x), var(--y)) scale(0.16); opacity: 0; }
  }
  @keyframes dim { 0%, 68% { opacity: 1; } 100% { opacity: 0; } }
  @keyframes say { 0% { opacity: 0; transform: translateY(8px); } 14%, 72% { opacity: 1; transform: none; } 100% { opacity: 0; transform: none; } }
  @keyframes plain { 0% { opacity: 0; } 14%, 70% { opacity: 1; } 100% { opacity: 0; } }
  @media (prefers-reduced-motion: reduce) { .ended-tile, .ended-text, .ended::before { animation-name: plain; } }
</style>
