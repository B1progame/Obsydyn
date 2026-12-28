<!-- The webcam on a computer: a photo, or a video with sound recorded by MediaRecorder. The microphone is only
     asked for when the video mode is chosen, and everything is switched off when this closes. -->
<script lang="ts">
  import { segDrag } from "../segdrag";
  import MIcon from "./MIcon.svelte";
  import { mt, fileSize } from "./medialang";
  import { MAX_BYTES } from "./types";

  let { onshot, onclose }: { onshot: (file: File) => void; onclose: () => void } = $props();
  let mode = $state<"photo" | "video">("photo");
  let video = $state<HTMLVideoElement>();
  let stream: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;
  let chunks: Blob[] = [];
  let bytes = $state(0);
  let recording = $state(false);
  let ready = $state(false);
  let denied = $state(false);

  function modal(node: HTMLDialogElement) {
    const opener = document.activeElement as HTMLElement | null;
    node.showModal();
    return { destroy: () => { node.close(); opener?.focus(); } };
  }
  const release = () => { stream?.getTracks().forEach((t) => t.stop()); stream = null; };

  $effect(() => {
    const withSound = mode === "video";
    let off = false;
    ready = false; denied = false;
    navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: withSound }).then((s) => {
      if (off) return s.getTracks().forEach((t) => t.stop());
      stream = s;
      video!.srcObject = s;
      ready = true;
    }).catch(() => { if (!off) denied = true; });
    return () => { off = true; if (recorder && recorder.state !== "inactive") { recorder.onstop = null; recorder.stop(); } recording = false; release(); };
  });

  function shoot() {
    const c = Object.assign(document.createElement("canvas"), { width: video!.videoWidth, height: video!.videoHeight });
    c.getContext("2d")!.drawImage(video!, 0, 0);
    c.toBlob((b) => { if (b) onshot(new File([b], "photo.jpg", { type: b.type })); }, "image/jpeg", 0.92);
  }
  function record() {
    if (recording) return recorder!.stop();
    // Safari records MP4; the others are asked for MP4 first, which every iPhone can play
    const type = ["video/mp4;codecs=avc1,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t));
    recorder = new MediaRecorder(stream!, { mimeType: type, videoBitsPerSecond: 4_000_000 });
    chunks = []; bytes = 0;
    recorder.ondataavailable = (e) => {
      chunks.push(e.data);
      bytes += e.data.size;
      if (bytes > MAX_BYTES.video * 0.95 && recorder?.state === "recording") recorder.stop();
    };
    recorder.onstop = () => {
      recording = false;
      const mime = recorder!.mimeType.split(";")[0] || "video/webm";
      onshot(new File(chunks, "video", { type: mime }));
      chunks = [];
    };
    recorder.start(1000);
    recording = true;
  }
</script>

<dialog use:modal class="cam" aria-label={mt("att.camera")} oncancel={(e) => { e.preventDefault(); onclose(); }}>
  <header>
    <button class="round" aria-label={mt("view.close")} onclick={onclose}><MIcon name="x" /></button>
    {#if recording}<span class="time" role="status"><i></i>{fileSize(bytes)}</span>{/if}
  </header>
  <div class="finder">
    <!-- svelte-ignore a11y_media_has_caption -->
    <video bind:this={video} autoplay muted playsinline></video>
    {#if denied}<p role="alert">{mt("cam.denied")}</p>{/if}
  </div>
  <footer>
    <div class="modes" use:segDrag role="group">
      {#each ["photo", "video"] as const as m (m)}<button aria-pressed={mode === m} disabled={recording} onclick={() => (mode = m)}>{mt("cam." + m)}</button>{/each}
    </div>
    <button class="shutter" class:video={mode === "video"} class:recording disabled={!ready} aria-label={mt(mode === "photo" ? "cam.shoot" : recording ? "cam.stop" : "cam.rec")} onclick={mode === "photo" ? shoot : record}><i></i></button>
  </footer>
</dialog>

<style>
  .cam { position: fixed; inset: 0; width: 100%; height: 100%; max-width: none; max-height: none; margin: 0; border: 0; background: #000; color: var(--ink); display: flex; flex-direction: column; padding: max(12px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right)) max(16px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left)); }
  header { display: flex; align-items: center; justify-content: space-between; min-height: 44px; }
  .round { width: 44px; height: 44px; border-radius: 50%; display: grid; place-items: center; background: var(--well-2); }
  .time { display: flex; align-items: center; gap: 8px; font-variant-numeric: tabular-nums; }
  .time i { width: 9px; height: 9px; border-radius: 50%; background: var(--bad-fill); }
  /* out of the flow, so a large picture can never push the shutter off the screen */
  .finder { flex: 1; min-height: 0; position: relative; }
  video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; border-radius: 18px; }
  .finder p { position: absolute; inset: 0; display: grid; place-items: center; padding: 16px; text-align: center; }
  footer { display: flex; flex-direction: column; align-items: center; gap: 14px; padding-top: 12px; }
  .modes { display: flex; gap: 4px; padding: 3px; border-radius: var(--r-full); background: var(--well); }
  .modes button { min-width: 88px; min-height: 44px; border-radius: var(--r-full); color: var(--muted); }
  .modes { --sd-pill: var(--well-2); }
  .modes button[aria-pressed="true"] { background: var(--well-2); color: var(--ink); }
  .shutter { width: 72px; height: 72px; border-radius: 50%; border: 3px solid var(--ink); display: grid; place-items: center; }
  .shutter i { width: 56px; height: 56px; border-radius: 50%; background: var(--ink); transition: transform 0.25s var(--ease), border-radius 0.25s var(--ease); }
  .shutter.video i { background: var(--bad-fill); }
  .shutter.recording i { transform: scale(0.5); border-radius: 8px; }
</style>
