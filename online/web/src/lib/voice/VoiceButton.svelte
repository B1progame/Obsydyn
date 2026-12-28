<script lang="ts">
  // In a call or a party: one button opens the effects; the one that is on is marked, one tap leads back.
  import { tick } from "svelte";
  import Icon from "../Icon.svelte";
  import { t } from "../i18n.svelte";
  import { isIos } from "../platform";
  import { setVoice, setVoiceQuiet, setVoiceRemember, voiceSupported, type Effect } from "../noise/noise";
  import { readVoice, voice } from "./voice.svelte";
  import VoiceRow from "./VoiceRow.svelte";

  const supported = voiceSupported();
  let open = $state(false);
  let button = $state<HTMLButtonElement>();
  let panel = $state<HTMLDivElement>();
  readVoice();

  async function show() {
    open = !open;
    if (!open) return;
    readVoice();
    await tick();
    panel?.querySelector<HTMLButtonElement>('[data-voice][aria-pressed="true"]')?.focus();
  }
  function close() {
    open = false;
    button?.focus();
  }
  function keys(e: KeyboardEvent) {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    close();
  }
</script>

{#if supported}
  <button bind:this={button} type="button" class="ctl voice-open" class:on={!!voice.effect} aria-expanded={open} onclick={show}>
    <Icon name={voice.effect ? "v-" + voice.effect : "voice"} /><span>{t("voice.button")}</span>
  </button>
  {#if open}
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div class="voice-panel" bind:this={panel} role="dialog" aria-modal="true" tabindex="-1" aria-label={t("voice.title")} onkeydown={keys}>
      <header><b>{t("voice.title")}</b><button type="button" class="voice-close" onclick={close}>{t("voice.close")}</button></header>
      {#if isIos()}
        <p class="note"><b>{t("noise.beta")}</b> {t(voice.quiet ? "voice.iosNoteQuiet" : "voice.iosNote")}</p>
        <label><input type="checkbox" checked={voice.quiet} onchange={(e) => setVoiceQuiet(e.currentTarget.checked)} /> {t("voice.iosQuiet")}</label>
      {/if}
      <VoiceRow value={voice.effect} onpick={(id: Effect) => setVoice(id)} />
      {#if voice.failed}<p class="note" role="alert">{t("voice.failed")}</p>{/if}
      <label><input type="checkbox" checked={voice.remember} onchange={(e) => setVoiceRemember(e.currentTarget.checked)} /> {t("voice.remember")}</label>
    </div>
  {/if}
{/if}

<style>
  .voice-open.on :global(.ic) { background: var(--ink); color: var(--bg); }
  .voice-panel { position: fixed; left: 0; right: 0; bottom: calc(108px + env(safe-area-inset-bottom)); margin: 0 auto; width: min(430px, calc(100% - 24px)); max-height: 60vh; overflow: auto; z-index: 60; display: grid; gap: 12px; padding: 14px; border-radius: 20px; background: var(--panel-2); border: 1px solid var(--line-2); box-shadow: 0 18px 50px rgb(0 0 0 / 45%); color: var(--ink); text-align: left; }
  header { display: flex; justify-content: space-between; align-items: center; }
  .voice-close { background: none; border: 0; color: var(--muted); font: inherit; min-height: 36px; padding: 0 6px; }
  .note { margin: 0; font-size: 0.8rem; color: var(--muted); }
  label { display: flex; align-items: center; gap: 8px; font-size: 0.82rem; min-height: 32px; }
</style>
