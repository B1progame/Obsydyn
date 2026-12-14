<script lang="ts">
  // A whole number that counts up to `value` and again whenever it changes. With reduced motion it just shows the number.
  import { Tween } from 'svelte/motion'
  import { cubicOut } from 'svelte/easing'
  let { value = 0, ms = 900 }: { value?: number; ms?: number } = $props()
  const still = () => typeof document !== 'undefined' && (!!document.querySelector('[data-motion="reduced"]') || matchMedia('(prefers-reduced-motion: reduce)').matches)
  const t = new Tween(0, { easing: cubicOut })
  $effect(() => { t.set(value, { duration: still() ? 0 : ms }) })
</script>

<span class="lg-num">{Math.round(t.current)}</span>
