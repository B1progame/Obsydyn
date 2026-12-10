<script lang="ts">
  // A progress bar: filled to `value` (0 to 1), or moving when how far is not known (`value` null).
  let { value = null, label = '', detail = '' }: { value?: number | null; label?: string; detail?: string } = $props()
</script>

<div class="pb" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={value === null ? undefined : Math.round(value * 100)} aria-label={label}>
  {#if label || detail}<div class="row"><span class="l">{label}</span><span class="d">{detail}</span></div>{/if}
  <div class="track" class:busy={value === null}><i style:width={value === null ? undefined : Math.max(2, Math.round(value * 100)) + '%'}></i></div>
</div>

<style>
  .pb { display: flex; flex-direction: column; gap: 10px; width: 100%; }
  .row { display: flex; justify-content: space-between; gap: 16px; font-size: 1rem; }
  .l { color: var(--ink); font-weight: 600; }
  .d { color: var(--faint); font-variant-numeric: tabular-nums; }
  .track { position: relative; height: 8px; border-radius: 4px; background: rgba(255, 255, 255, 0.1); overflow: hidden; }
  .track i { position: absolute; left: 0; top: 0; bottom: 0; border-radius: inherit; background: linear-gradient(90deg, #8b7bff, #4fb6ff); transition: width 0.35s var(--ease); }
  .track.busy i { width: 34%; animation: slide 1.3s ease-in-out infinite; }
  @keyframes slide { from { left: -34%; } to { left: 100%; } }
</style>
