<script lang="ts">
  // What was typed, with the blinking cursor right after it; empty: the cursor first, then the hint.
  let { value = '', placeholder = '' }: { value?: string; placeholder?: string } = $props()
</script>

<span class="tc">{#if value}{value}<i class="c"></i>{:else}<i class="c"></i><span class="ph">{placeholder}</span>{/if}</span>

<style>
  .tc { min-width: 0; flex: 1; overflow-wrap: anywhere; }
  .c { display: inline-block; width: 3px; height: 1.1em; margin: 0 3px 0 2px; vertical-align: -0.17em; border-radius: 2px; background: var(--ac); animation: tcblink 1.06s steps(2, jump-none) infinite; }
  .ph { color: var(--faint); }
  @keyframes tcblink { 50% { opacity: 0; } }
</style>
