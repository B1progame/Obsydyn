<script lang="ts">
  // The own picture: choose, move and zoom inside the round shape, save or remove.
  import { app, loadPics } from "./state.svelte";
  import { api, ApiError } from "./api";
  import { t, errText } from "./i18n.svelte";
  import { toast } from "./ui.svelte";
  import { base64url, clamp, draw, encode, openPhoto, type Crop } from "./picture";
  import Sheet from "./Sheet.svelte";
  import Avatar from "./Avatar.svelte";
  import Icon from "./Icon.svelte";

  let { onclose }: { onclose: () => void } = $props();

  let photo = $state.raw<HTMLImageElement | null>(null);
  let crop = $state<Crop>({ zoom: 1, x: 0, y: 0 });
  let canvas = $state<HTMLCanvasElement>();
  let busy = $state(false);
  let error = $state("");
  const has = $derived(!!app.pics[app.user!.id]);

  const fit = (c: Crop) => clamp(c, photo!.naturalWidth, photo!.naturalHeight);
  $effect(() => { if (canvas && photo) draw(canvas, photo, crop); });
  $effect(() => { const img = photo; return () => { if (img) URL.revokeObjectURL(img.src); }; });

  async function choose(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    error = "";
    const img = await openPhoto(file);
    if (!img) { error = t("pic.unreadable"); return; }
    crop = { zoom: 1, x: img.naturalWidth / 2, y: img.naturalHeight / 2 };
    photo = img;
  }

  /** picture pixels per screen pixel */
  const scale = () => Math.min(photo!.naturalWidth, photo!.naturalHeight) / crop.zoom / (canvas?.clientWidth || 1);
  const move = (dx: number, dy: number) => (crop = fit({ zoom: crop.zoom, x: crop.x - dx * scale(), y: crop.y - dy * scale() }));
  const zoomTo = (zoom: number) => (crop = fit({ ...crop, zoom }));

  const fingers = new Map<number, { x: number; y: number }>();
  const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  function down(e: PointerEvent) {
    canvas!.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }
  function drag(e: PointerEvent) {
    const last = fingers.get(e.pointerId);
    if (!last) return;
    const before = fingers.size === 2 ? spread() : 0;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 1) move(e.clientX - last.x, e.clientY - last.y);
    else if (before) zoomTo(crop.zoom * (spread() / before));
  }
  const up = (e: PointerEvent) => fingers.delete(e.pointerId);
  function keys(e: KeyboardEvent) {
    const step = e.shiftKey ? 40 : 10;
    const moves: Record<string, () => void> = {
      ArrowLeft: () => move(step, 0), ArrowRight: () => move(-step, 0), ArrowUp: () => move(0, step), ArrowDown: () => move(0, -step),
      "+": () => zoomTo(crop.zoom * 1.1), "=": () => zoomTo(crop.zoom * 1.1), "-": () => zoomTo(crop.zoom / 1.1),
    };
    if (moves[e.key]) { e.preventDefault(); moves[e.key](); }
  }
  /** the wheel must not scroll the sheet behind, so the listener cannot be passive */
  function wheel(node: HTMLElement) {
    const on = (e: WheelEvent) => { e.preventDefault(); zoomTo(crop.zoom * Math.exp(-e.deltaY / 500)); };
    node.addEventListener("wheel", on, { passive: false });
    return { destroy: () => node.removeEventListener("wheel", on) };
  }

  async function run(job: () => Promise<void>, done: string) {
    busy = true; error = "";
    try { await job(); await loadPics(); toast(t(done)); onclose(); }
    catch (e) { error = errText(e instanceof ApiError ? e.code : "generic"); }
    finally { busy = false; }
  }
  const save = () => run(async () => { await api("PUT", "/api/me/avatar", { data: await base64url(await encode(photo!, crop)) }); }, "pic.saved");
  const remove = () => run(async () => { await api("DELETE", "/api/me/avatar"); }, "pic.removed");
</script>

<Sheet title={t("pic.title")} {onclose}>
  <div class="pic-sheet">
    {#if photo}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions, a11y_no_interactive_element_to_noninteractive_role -->
      <canvas class="pic-stage" bind:this={canvas} width="640" height="640" tabindex="0" role="application" aria-label={t("pic.stage")}
        use:wheel onpointerdown={down} onpointermove={drag} onpointerup={up} onpointercancel={up} onkeydown={keys}></canvas>
      <label class="pic-zoom"><span>{t("pic.zoom")}</span>
        <input type="range" min="1" max="4" step="0.01" value={crop.zoom} oninput={(e) => zoomTo(Number(e.currentTarget.value))} /></label>
    {:else}
      <span class="pic-now"><Avatar name={app.user!.displayName} id={app.user!.id} size={160} /></span>
    {/if}
    {#if error}<p class="err" role="alert">{error}</p>{/if}
    <label class="btn pic-choose" class:primary={!photo}>
      <Icon name="profile" />{t(photo || has ? "pic.other" : "pic.choose")}
      <input class="sr-file" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" onchange={choose} disabled={busy} />
    </label>
    {#if photo}<button class="btn primary" onclick={save} disabled={busy}>{t("pic.save")}</button>
    {:else if has}<button class="btn danger" onclick={remove} disabled={busy}>{t("pic.remove")}</button>{/if}
    <p class="quiet pic-note">{t("pic.privacy")}</p>
  </div>
</Sheet>
