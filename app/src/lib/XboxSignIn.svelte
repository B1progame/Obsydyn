<script lang="ts">
  // Signing in to Xbox like on a console: a code on this screen, typed at microsoft.com/link on a phone.
  import { onMount } from 'svelte'
  import { api, type XboxCode } from './api'
  import { backHandlers, focusFirst } from './nav'
  import { gs } from './state.svelte'
  let { onclose, ondone }: { onclose: () => void; ondone: (gamertag: string) => void } = $props()
  let code = $state<XboxCode | null>(null)
  let error = $state('')
  let timer: ReturnType<typeof setTimeout> | undefined
  let gone = false
  const address = $derived(code?.url.replace(/^https?:\/\/(www\.)?/, '') ?? '')

  async function begin() {
    clearTimeout(timer)
    error = ''; code = null
    try { const c = await api.xboxStart(gs('xbox_client_id')); if (gone) return; code = c; wait(c, Date.now() + c.expires * 1000) }
    catch (e) { error = String(e) }
    setTimeout(() => focusFirst(), 60)
  }
  function wait(c: XboxCode, until: number) {
    timer = setTimeout(async () => {
      try {
        const tag = await api.xboxPoll(gs('xbox_client_id'), c.device_code)
        if (gone) return
        if (tag !== null) return ondone(tag || 'Xbox')
        if (Date.now() > until) { error = 'The code ran out'; return }
        wait(c, until)
      } catch (e) { if (!gone) error = String(e) }
    }, (c.interval + 1) * 1000)
  }
  onMount(() => { backHandlers.xboxsignin = onclose; begin(); return () => { gone = true; clearTimeout(timer); delete backHandlers.xboxsignin } })
</script>

<div class="xs lg-scrim">
  <div class="panel lg" data-ov>
    <div class="lg-title">Sign in to Xbox</div>
    {#if error}
      <div class="lg-sub">{error}</div>
    {:else if code}
      <div class="lg-sub">On your phone or PC, open <b>{address}</b> and enter this code. You sign in there, Obsydyn never sees your password.</div>
      <div class="code lg-field lg-num" aria-label="Code {code.user_code}">{code.user_code}</div>
      <div class="hint">Waiting for you to finish there</div>
    {:else}
      <div class="lg-sub">Getting a code from Microsoft</div>
    {/if}
    <div class="row">
      {#if error}<button class="lg-pill pri" data-f data-default onclick={begin}>Try again</button>{/if}
      {#if code && !error}<button class="lg-pill" data-f onclick={() => code && api.openUrl(code.url).catch(e => (error = String(e)))}>Open on this PC</button>{/if}
      <button class="lg-pill" data-f onclick={onclose}>Cancel</button>
    </div>
  </div>
</div>

<style>
  .xs { z-index: 80; }
  .panel { width: 940px; padding: 44px 48px; display: flex; flex-direction: column; gap: 22px; }
  .lg-sub b { color: var(--ink); }
  .code { font-size: 5rem; font-weight: 760; letter-spacing: 0.14em; justify-content: center; padding: 22px 0; min-height: 0; border-radius: 44px; }
  .hint { color: var(--dim); text-align: center; }
  .row { display: flex; gap: 12px; justify-content: flex-end; }
</style>
