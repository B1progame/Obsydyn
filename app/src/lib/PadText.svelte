<script lang="ts">
  // The on-screen keys for a text box of a page (padkeys.svelte.ts). The box hears the text as if it were typed.
  import AskText from './AskText.svelte'
  import { padText } from './padkeys.svelte'

  function write(v: string) {
    const el = padText.el
    if (!el?.isConnected) return
    el.value = v
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }
</script>

{#if padText.el}
  <AskText title={padText.el.getAttribute('aria-label') || padText.el.placeholder || ''} value={padText.el.value} raw onsave={write} onclose={() => (padText.el = null)} />
{/if}
