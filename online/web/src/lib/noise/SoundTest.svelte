<script lang="ts">
  // Records five seconds and plays them as they were and as the others would get them. One tap, on this device only.
  import { onDestroy } from "svelte";
  import { t } from "../i18n.svelte";
  import { closeMic, openMic } from "../mic.svelte";
  import { noiseSample, noiseWanted, type Effect } from "./noise";

  // without an effect: the test of the noise removal; with one: listening to yourself
  let { effect = "" }: { effect?: Effect } = $props();

  let step = $state<"" | "recording" | "failed">("");
  let urls = $state<{ before: string; after: string } | null>(null);
  function drop() {
    if (urls) { URL.revokeObjectURL(urls.before); URL.revokeObjectURL(urls.after); }
    urls = null;
  }
  onDestroy(drop);
  async function record() {
    drop();
    step = "recording";
    try {
      const s = await noiseSample(() => openMic(false), closeMic, { noise: effect ? noiseWanted() : true, effect });
      urls = { before: URL.createObjectURL(s.before), after: URL.createObjectURL(s.after) };
      step = "";
    } catch { step = "failed"; }
  }
</script>

<div class="soundtest">
  <button type="button" class="btn" disabled={step === "recording"} onclick={record}>{t(step === "recording" ? "noise.recording" : "noise.try")}</button>
  <small class="hint" role="status">{step === "failed" ? t("noise.tryFailed") : ""}</small>
  {#if urls}
    <p><span>{t("noise.before")}</span><audio controls src={urls.before}></audio></p>
    <p><span>{t("noise.after")}</span><audio controls src={urls.after}></audio></p>
  {/if}
</div>

<style>
  .soundtest { display: grid; gap: 8px; justify-items: start; margin-top: 10px; }
  p { display: grid; gap: 4px; margin: 0; width: 100%; }
  audio { width: 100%; max-width: 340px; }
</style>
