<script lang="ts">
  // The Obsydyn mark: the faceted gem from the intro, in the aurora colours.
  let { size = 64, glow = false }: { size?: number; glow?: boolean } = $props()
  const F: [string, string, string][] = [
    ['10,40 30,22 38,40', '#6f8dff', '#2b3fa8'], ['30,22 50,40 38,40', '#b4c6ff', '#4e6dff'], ['30,22 70,22 50,40', '#eef2ff', '#9fb3ff'],
    ['70,22 62,40 50,40', '#d9b8ff', '#7d54e8'], ['70,22 90,40 62,40', '#c18bff', '#5a2fc2'],
    ['10,40 34,40 50,86', '#28b6ea', '#16358f'], ['34,40 50,40 50,86', '#7ad8ff', '#3b6cf0'], ['50,40 66,40 50,86', '#9d8cff', '#4a35c9'], ['66,40 90,40 50,86', '#e08cff', '#7a2ec0'],
  ]
  const id = 'lg' + Math.random().toString(36).slice(2, 7)
</script>

<svg class:glow width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
  <defs>
    {#each F as f, i}<linearGradient id="{id}{i}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color={f[1]} /><stop offset="1" stop-color={f[2]} /></linearGradient>{/each}
  </defs>
  {#each F as f, i}<polygon points={f[0]} fill="url(#{id}{i})" />{/each}
  <path d="M30 22H70L90 40L50 86L10 40Z M10 40H90 M30 22L38 40L50 40L62 40L70 22 M30 22L50 40L70 22 M34 40L50 86L66 40 M50 40V86" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="1.1" stroke-linejoin="round" />
</svg>

<style>
  svg { display: block; overflow: visible; }
  .glow { filter: drop-shadow(0 0 14px rgba(140, 160, 255, 0.55)) drop-shadow(0 6px 18px rgba(0, 0, 0, 0.45)); }
</style>
