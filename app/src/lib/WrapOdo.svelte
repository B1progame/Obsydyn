<script lang="ts">
  // A whole number as an odometer: every digit is a strip of 0 to 9 that rolls to its place (transform only, so it stays
  // smooth on a weak handheld). The left digits roll a little longer, like the numbers of a meter. Reduced motion: the
  // number is simply there.
  import { onMount } from 'svelte'
  import { fmt } from './wrapfmt'
  let { value = 0, ms = 1900, still = false, delay = 500 }: { value?: number; ms?: number; still?: boolean; delay?: number } = $props()
  const chars = $derived(fmt(Math.max(0, Math.round(value))).split(''))
  let on = $state(false), set = $state(false)
  onMount(() => {
    if (still) { on = true; set = true; return }
    const t = setTimeout(() => (on = true), delay)
    const t2 = setTimeout(() => (set = true), delay + ms + chars.length * 260 + 400)
    return () => { clearTimeout(t); clearTimeout(t2) }
  })
  const digits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
  const lastDigit = $derived(chars.length - 1)
</script>

<span class="odo" role="img" aria-label={fmt(Math.round(value))}>
  {#each chars as c, i (i)}
    {#if /\d/.test(c)}
      <span class="col" class:set aria-hidden="true"><span class="strip" class:still style:transform="translate3d(0, {on ? -Number(c) * 10 : 0}%, 0)" style:transition-duration="{ms + (lastDigit - i) * 260}ms">{#each digits as d}<span>{d}</span>{/each}</span></span>
    {:else}<span class="sep" aria-hidden="true">{c}</span>{/if}
  {/each}
</span>

<style>
  .odo { letter-spacing: 0; display: inline-flex; align-items: flex-start; line-height: 1; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .col { display: block; height: 1em; overflow: hidden; padding: 0 0.04em; margin-right: -0.05em; }
  /* the soft edges only while it rolls; once it rests the digit is whole */
  .col:not(.set) { -webkit-mask-image: linear-gradient(to bottom, transparent 0, #000 9%, #000 83%, transparent 97%); mask-image: linear-gradient(to bottom, transparent 0, #000 9%, #000 83%, transparent 97%); }
  .strip { display: flex; flex-direction: column; transition-property: transform; transition-timing-function: cubic-bezier(0.16, 1, 0.3, 1); will-change: transform; }
  .strip.still { transition: none; }
  .strip span { display: block; height: 1em; line-height: 1; text-align: center; }
  .sep { display: block; height: 1em; line-height: 1; width: 0.34em; text-align: center; }
</style>
