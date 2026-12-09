<script lang="ts">
  import { ICONS } from './icons'
  let { name, size = 24, sw }: { name: string; size?: number; sw?: number } = $props()
</script>

<svg class="ic" viewBox="0 0 24 24" width={size} height={size} style={sw ? `stroke-width:${sw}` : undefined} aria-hidden="true">{@html ICONS[name] ?? ''}</svg>
