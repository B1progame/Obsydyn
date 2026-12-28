<script lang="ts">
  // Settings, calls and microphone: what the effects are, and listening to yourself before anyone else does.
  import { t } from "../i18n.svelte";
  import { isIos } from "../platform";
  import { voiceSupported, type Effect } from "../noise/noise";
  import SoundTest from "../noise/SoundTest.svelte";
  import "./voice.svelte";
  import VoiceRow from "./VoiceRow.svelte";

  const supported = voiceSupported();
  let pick = $state<Effect>("");
</script>

{#if supported}
  <section class="panel voice-settings">
    <b>{t("voice.title")}</b>
    <small class="hint">{t("voice.settingsText")}</small>
    {#if isIos()}<small class="hint"><b>{t("noise.beta")}</b> {t("voice.iosNote")}</small>{/if}
    <VoiceRow value={pick} onpick={(id: Effect) => (pick = id)} />
    {#if pick}
      <small class="hint">{t("voice.headphones")}</small>
      {#key pick}<SoundTest effect={pick} />{/key}
    {/if}
  </section>
{/if}

<style>
  .voice-settings { display: grid; gap: 8px; }
</style>
