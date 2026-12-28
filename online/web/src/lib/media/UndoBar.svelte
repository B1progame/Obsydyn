<!-- A few seconds to take a delete back. Nothing has been sent or removed while this shows. -->
<script lang="ts">
  import { mt } from "./medialang";
  let { onundo }: { onundo: () => void } = $props();
</script>

<div class="undo" role="status">
  <span>{mt("msg.deletedUndo")}</span>
  <button type="button" onclick={onundo}>{mt("msg.undo")}</button>
  <i aria-hidden="true"></i>
</div>

<style>
  .undo { position: relative; overflow: hidden; display: flex; align-items: center; justify-content: space-between; gap: 14px; margin: 4px auto; width: fit-content; max-width: 100%; padding: 2px 6px 2px 16px; border-radius: var(--r-full); background: var(--panel-3); border: 1px solid var(--line-2); font-size: 0.875rem; }
  button { min-height: 44px; padding: 0 12px; color: var(--accent); font-weight: 640; }
  i { position: absolute; left: 0; bottom: 0; height: 2px; width: 100%; background: var(--accent); transform-origin: left; animation: run 5s linear forwards; }
  @keyframes run { to { transform: scaleX(0); } }
  @media (prefers-reduced-motion: reduce) { i { display: none; } }
</style>
