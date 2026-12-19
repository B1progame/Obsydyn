<script lang="ts">
  // A round trophy medal in the colour of its tier, drawn (no picture needed). With an icon it carries the trophy's own picture.
  let { tier, icon = '', size = 84 }: { tier: 'platinum' | 'gold' | 'silver' | 'bronze'; icon?: string; size?: number } = $props()
  const C = { platinum: ['#f1f4ff', '#9aa6d6', '#5b6797'], gold: ['#ffe9a3', '#e0a93a', '#8d5f12'], silver: ['#f4f6fa', '#aeb4c2', '#666c7a'], bronze: ['#f6c79a', '#c47a3d', '#6e3b17'] }
  const c = $derived(C[tier])
</script>

<span class="md" style:width="{size}px" style:height="{size}px" style:--a={c[0]} style:--b={c[1]} style:--c={c[2]} aria-hidden="true">
  {#if icon}<img src={icon} alt="" draggable="false" />{:else}
    <svg viewBox="0 0 24 24"><path d="M12 5.2l1.9 4 4.4.6-3.2 3.1.8 4.4L12 15l-3.9 2.3.8-4.4-3.2-3.1 4.4-.6z" fill="rgba(255,255,255,.92)" /></svg>
  {/if}
</span>

<style>
  .md { display: inline-grid; place-items: center; border-radius: 50%; background: radial-gradient(120% 120% at 30% 18%, var(--a), var(--b) 52%, var(--c)); box-shadow: inset 0 1.5px 0 rgba(255, 255, 255, 0.6), inset 0 -3px 6px rgba(0, 0, 0, 0.25), 0 6px 18px rgba(0, 0, 0, 0.4); overflow: hidden; flex: none; position: relative; }
  .md::after { content: ''; position: absolute; inset: 9%; border-radius: 50%; box-shadow: inset 0 0 0 1.5px rgba(255, 255, 255, 0.35); pointer-events: none; }
  svg { width: 56%; height: 56%; filter: drop-shadow(0 1px 1px rgba(0, 0, 0, 0.3)); }
  img { width: 100%; height: 100%; object-fit: cover; display: block; }
</style>
