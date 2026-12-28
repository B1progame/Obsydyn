<script lang="ts">
  // Strong noise removal on or off, for this device and account. Also during a call.
  import { onMount } from "svelte";
  import { t } from "../i18n.svelte";
  import "../mic.svelte"; // tells noise.ts whose choice this is
  import { isIos } from "../platform";
  import SoundTest from "./SoundTest.svelte";
  import { noiseState, noiseSupported, noiseWanted, onNoise, setNoise } from "./noise";

  const supported = noiseSupported();
  // on iPhone and iPad it is new and only works while the app is in front: said plainly, with a test beside it
  const trial = supported && isIos();
  let on = $state(noiseWanted());
  let failed = $state(noiseState() === "failed");
  onMount(() => onNoise(() => (failed = noiseState() === "failed")));
  function change(e: Event) {
    on = (e.currentTarget as HTMLInputElement).checked;
    failed = false;
    setNoise(on);
  }
</script>

<section class="panel">
  <label class="toggle"><span>{t("noise.title")}<small class="hint">{t(!supported ? "noise.notHere" : failed && on ? "noise.failed" : "noise.text")}</small>{#if trial}<small class="hint"><b>{t("noise.beta")}</b> {t("noise.iosText")}</small>{/if}</span><input type="checkbox" role="switch" checked={supported && on} disabled={!supported} onchange={change} /></label>
  {#if trial}<SoundTest />{/if}
</section>
