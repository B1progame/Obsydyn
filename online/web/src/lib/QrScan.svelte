<script lang="ts">
  // The camera looks for the code a PC shows. Video only, never the microphone, and it is let go at once.
  import { onDestroy } from "svelte";
  import { linkCode } from "./qr/code";
  import { reader } from "./qr/read";
  import { call } from "./call.svelte";
  import { party } from "./party.svelte";
  import { isIos } from "./platform";
  import { t } from "./i18n.svelte";

  let { onfound, onclose }: { onfound: (code: string) => void; onclose: () => void } = $props();

  let video = $state<HTMLVideoElement>();
  let message = $state("");
  let foreign = $state(false);
  let stream: MediaStream | undefined, timer: ReturnType<typeof setTimeout> | undefined, over = false;

  function release() {
    over = true;
    clearTimeout(timer);
    stream?.getTracks().forEach((track) => track.stop());
    stream = undefined;
  }
  onDestroy(release);

  async function start() {
    // an iPhone has one camera user at a time: a running call keeps it
    if (isIos() && (call.camera || party.camera)) return void (message = "qr.busy");
    try {
      const read = await reader();
      const got = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 } }, audio: false });
      if (over) return got.getTracks().forEach((track) => track.stop());
      stream = got;
      video!.srcObject = got;
      await video!.play();
      let refused = 0;
      const look = async () => {
        if (over) return;
        const text = await read(video!).catch(() => "");
        if (over) return;
        if (text) {
          const code = linkCode(text, location.origin);
          if (code) { release(); return onfound(code); }
          // never opened, never shown: only said
          foreign = true; refused = Date.now();
        } else if (Date.now() - refused > 2500) foreign = false;
        timer = setTimeout(look, 200);
      };
      look();
    } catch { message = "qr.noCamera"; }
  }
  $effect(() => { if (video && !stream && !over) start(); });
</script>

<svelte:document onvisibilitychange={() => { if (document.hidden) { release(); onclose(); } }} />
<svelte:window onkeydown={(e) => { if (e.key === "Escape") { e.preventDefault(); onclose(); } }} />

<div class="scan" role="dialog" aria-modal="true" aria-label={t("qr.pc")}>
  <!-- svelte-ignore a11y_media_has_caption -->
  <video bind:this={video} playsinline muted></video>
  <div class="finder" class:bad={foreign} aria-hidden="true"><i></i><i></i><i></i><i></i></div>
  <p class="hint-line" role="status">{t(message || (foreign ? "qr.foreign" : "qr.aim"))}</p>
  <button class="btn" onclick={onclose}>{t("qr.close")}</button>
</div>

<style>
  .scan { position: fixed; inset: 0; z-index: 80; background: #000; display: grid; grid-template-rows: 1fr auto auto; justify-items: center; gap: 14px; padding: calc(env(safe-area-inset-top) + 16px) 20px calc(env(safe-area-inset-bottom) + 24px); }
  video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .finder { position: relative; align-self: center; width: min(70vw, 60vh, 320px); aspect-ratio: 1; border-radius: 28px; box-shadow: 0 0 0 200vmax rgb(0 0 0 / 50%); }
  .finder i { position: absolute; width: 44px; height: 44px; border: 3px solid #fff; border-right: 0; border-bottom: 0; border-radius: 20px 0 0 0; }
  .finder i:nth-child(1) { left: 0; top: 0; }
  .finder i:nth-child(2) { right: 0; top: 0; transform: rotate(90deg); }
  .finder i:nth-child(3) { right: 0; bottom: 0; transform: rotate(180deg); }
  .finder i:nth-child(4) { left: 0; bottom: 0; transform: rotate(270deg); }
  .finder.bad i { border-color: #ffb4b4; }
  .hint-line { position: relative; margin: 0; max-width: 34ch; text-align: center; color: #fff; text-shadow: 0 1px 6px #000; }
  .scan .btn { position: relative; min-width: 160px; }
</style>
