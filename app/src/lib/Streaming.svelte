<script lang="ts">
  // A guide for streaming to another screen with Sunshine and Moonlight. Obsydyn installs nothing and opens no
  // port: every step is the person's own click in Sunshine.
  import Row from './Row.svelte'
  import { toast } from './state.svelte'
  import { api } from './api'
  import { tr } from './lang.svelte'

  let found = $state<boolean | null>(null)
  let st = $state({ sunshine: false, running: false, moonlight: false })
  const look = () => api.streamState().then(v => { st = v; found = v.sunshine }).catch(() => (found = false))
  look()
  const start = (which: 'sunshine' | 'moonlight') => api.streamStart(which).then(() => { toast('Started'); setTimeout(look, 2500) }).catch(e => toast(String(e)))
  const open = (url: string) => api.openUrl(url).catch(() => toast('This link cannot be opened'))
</script>

{#if found === false}
  <Row label="Sunshine is not installed" desc="Free program that streams this PC to a TV, phone or laptop. Its page opens in the browser; you decide about installing." kind="button" value="Open" onclick={() => open('https://github.com/LizardByte/Sunshine/releases/latest')} />
{:else if found}
  {#if !st.running}<Row label="Start Sunshine" desc="It is installed and not running. It stays in your home network." kind="button" value="Start" onclick={() => start('sunshine')} />{/if}
  <Row label="Set up Sunshine" desc="Opens its own page on this PC. The first time you choose a name and password there. The browser warns about its certificate; that is expected for this PC." kind="button" value="Open" onclick={() => open('https://localhost:47990')} />
  {#if st.running}<Row label="Pair a device" desc="Opens the PIN page of Sunshine. Type the number Moonlight shows on the other device there." kind="button" value="Open" onclick={() => open('https://localhost:47990/pin')} />{/if}
  <p class="note">{tr('1. Install Moonlight on the other device. 2. Choose this PC there and it shows a number. 3. Type the number on the PIN page of Sunshine.')}</p>
  <p class="note">{tr('Windows may ask whether Sunshine may use the network. Allow private networks only.')}</p>
{/if}

{#if st.moonlight}<Row label="Open Moonlight" desc="For this PC as the second screen: pick the other PC there and press Desktop." kind="button" value="Open" onclick={() => start('moonlight')} />{/if}

<style>
  .note { color: var(--dim); font-size: 1.0625rem; margin: 4px 8px; line-height: 1.45; }
</style>
