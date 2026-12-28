<script lang="ts">
  import AttachMenu from "../lib/media/AttachMenu.svelte";
  import Camera from "../lib/media/Camera.svelte";
  import GifPicker from "../lib/media/GifPicker.svelte";
  import MediaBubble from "../lib/media/MediaBubble.svelte";
  import MediaStorage from "../lib/media/MediaStorage.svelte";
  import MessageMenu from "../lib/media/MessageMenu.svelte";
  import PreviewSheet from "../lib/media/PreviewSheet.svelte";
  import UndoBar from "../lib/media/UndoBar.svelte";
  import Viewer, { type View } from "../lib/media/Viewer.svelte";
  import { press } from "../lib/media/press";
  import { prepare, type Prepared } from "../lib/media/prepare";
  import { seal, unseal } from "../lib/media/files";
  import { createMediaStore, idbBackend } from "../lib/media/store";
  import { createTransfers, type Progress, type Transfers } from "../lib/media/transfer";
  import { previewSide, parseItem, wireItem, type MediaItem } from "../lib/media/types";
  import { mt } from "../lib/media/medialang";
  import EffectText from "../lib/effects/EffectText.svelte";
  import BubbleEffect from "../lib/effects/BubbleEffect.svelte";
  import ScreenEffect from "../lib/effects/ScreenEffect.svelte";
  import EffectPicker from "../lib/effects/EffectPicker.svelte";
  import { TEXT, type ScreenFx } from "../lib/effects/model";
  import Sticker from "../lib/stickers/Sticker.svelte";
  import { STICKER_IDS } from "../lib/stickers/ids";
  import Icon from "../lib/Icon.svelte";

  const view = new URLSearchParams(location.search).get("view") ?? "chat";

  // two devices in this one page, with real connections and real databases
  const peers = { ann: { user: "ann", device: "dev_ann_harness1" }, bob: { user: "bob", device: "dev_bob_harness1" } };
  const stores = { ann: createMediaStore(idbBackend("h-ann")), bob: createMediaStore(idbBackend("h-bob")) };
  let states = $state<Record<string, Progress | undefined>>({});
  let urls = $state<Record<string, string | undefined>>({});
  let online = true;
  const nodes = {} as Record<"ann" | "bob", Transfers>;
  for (const who of ["ann", "bob"] as const) {
    nodes[who] = createTransfers({
      me: () => peers[who], store: stores[who], allowed: () => true, ice: () => [],
      async send(to, conv, s) {
        if (!online) return false;
        const other = to === peers.ann.device ? "ann" : "bob";
        setTimeout(() => void nodes[other].signal(peers[who], conv, s), 20);
        return true;
      },
      async changed(id, p) {
        if (who !== "bob") return;
        states[id] = p;
        if (p.phase === "done" && !urls[id]) {
          const item = items.find((i) => i.id === id);
          if (item) urls[id] = URL.createObjectURL(await unseal(stores.bob, item));
        }
      },
    });
  }

  let items = $state<MediaItem[]>([]);
  async function add(file: Blob, side = 16): Promise<MediaItem> {
    const p = await prepare(file);
    const s = await seal(stores.ann, p.file);
    await stores.ann.put({ id: s.id, owner: "ann", conv: "c", dir: "out", size: s.size, have: 999, done: true, at: Date.now(), pending: [peers.bob.device] });
    const item = parseItem(wireItem({ ...s, kind: p.kind, mime: p.mime, w: p.w, h: p.h, ...(p.dur !== undefined ? { dur: p.dur } : {}), preview: p.preview(side) }));
    if (!item) throw new Error("own item did not parse");
    items.push(item);
    return item;
  }
  const fetchItem = (i: MediaItem, by: "auto" | "user" = "user") => nodes.bob.want(i, "c", [peers.ann], by);
  (window as any).harness = {
    add, fetch: (id: string) => fetchItem(items.find((i) => i.id === id)!),
    offline: (v: boolean) => (online = !v), retry: () => nodes.bob.retry(),
    state: (id: string) => $state.snapshot(states[id]), open: () => nodes.ann.open() + nodes.bob.open(),
    items: () => $state.snapshot(items), url: (id: string) => urls[id],
    check: async (id: string) => (await unseal(stores.bob, items.find((i) => i.id === id)!)).size,
    pause: (id: string) => nodes.bob.pause(id), have: async (id: string) => (await stores.bob.get(id))?.have,
    clear: () => Promise.all([stores.ann.wipe(), stores.bob.wipe()]),
  };

  let menu = $state<DOMRect | null>(null);
  let viewing = $state<number | null>(null);
  let preview = $state<Prepared[] | null>(null);
  let camera = $state(false);
  let gifs = $state(false);
  let picking = $state(false);
  let undo = $state(false);
  let screen = $state<ScreenFx | null>(null);
  let draft = $state("Heute Abend zocken?");
  const views = $derived<View[]>(items.filter((i) => urls[i.id]).map((i) => ({ url: urls[i.id]!, kind: i.kind, mime: i.mime, blob: () => unseal(stores.bob, i) })));
  async function picked(files: File[]) {
    const out: Prepared[] = [];
    for (const f of files.slice(0, 10)) out.push(await prepare(f));
    preview = out;
  }
</script>

<div class="h">
  {#if view === "chat"}
    <header><b>Chat</b></header>
    <div class="log">
      {#if items.length}
        <div class="msg" use:press={(r) => (menu = r)} role="button" tabindex="0">
          <MediaBubble items={items.slice(0, 1)} mine={false} name="Ann" {states} {urls} onopen={() => (viewing = 0)} onload={(i) => fetchItem(i)} onpause={(i) => nodes.bob.pause(i.id)} oncancel={(i) => nodes.bob.cancel(i.id)} />
        </div>
      {/if}
      {#if items.length > 1}
        <div class="msg mine">
          <MediaBubble items={items.slice(1)} mine name="Bob" {states} {urls} onopen={(i) => (viewing = i + 1)} onload={(i) => fetchItem(i)} onpause={(i) => nodes.bob.pause(i.id)} oncancel={(i) => nodes.bob.cancel(i.id)} />
        </div>
      {/if}
      <div class="msg" use:press={(r) => (menu = r)} role="button" tabindex="0" id="textmsg"><p class="bubble">Halt mich fest, ich bin eine Nachricht.</p></div>
      <p class="bubble gone">{mt("msg.deleted")}</p>
      {#if undo}<UndoBar onundo={() => (undo = false)} />{/if}
      <div class="msg mine"><p class="bubble mine"><EffectText text="Das ist RIESIG und wackelt" ranges={[[8, 14, "big"], [19, 26, "shake"], [0, 3, "b"]]} /></p></div>
      <div class="msg"><BubbleEffect fx="ink"><p class="bubble">Die Überraschung ist um acht.</p></BubbleEffect></div>
      <div class="msg mine"><Sticker id="soon" /></div>
    </div>
    <form class="composer" onsubmit={(e) => e.preventDefault()}>
      <AttachMenu onfiles={picked} oncamera={() => (camera = true)} ongif={() => (gifs = true)} />
      <textarea rows="1" bind:value={draft} aria-label="Nachricht"></textarea>
      <button type="button" class="aa" aria-label={mt("fx.open")} onclick={() => (picking = true)}>Aa</button>
      <button class="send" aria-label="Senden"><Icon name="send" /></button>
    </form>
  {:else if view === "stickers"}
    <div class="wrap">{#each STICKER_IDS as id (id)}<Sticker {id} size={120} />{/each}</div>
  {:else if view === "effects"}
    <div class="col">
      {#each TEXT as f (f)}<p class="bubble"><EffectText text={"Effekt " + mt("fx." + f)} ranges={[[0, ("Effekt " + mt("fx." + f)).length, f]]} /></p>{/each}
      {#each ["slam", "loud", "gentle"] as const as b (b)}<BubbleEffect fx={b} fresh><p class="bubble">{mt("fx." + b)}</p></BubbleEffect>{/each}
      <div class="pair">{#each ["shards", "beam", "echo", "stars"] as const as s (s)}<button class="btn" onclick={() => (screen = s)}>{mt("fx." + s)}</button>{/each}</div>
    </div>
  {:else if view === "storage"}
    <div class="wrap"><MediaStorage used={() => stores.ann.used("ann")} onclear={() => stores.ann.wipe()} /></div>
  {/if}
</div>

{#if menu}<MessageMenu anchor={menu} mine={false} canCopy canDeleteAll oncopy={() => {}} onreact={() => {}} ondeleteme={() => (undo = true)} ondeleteall={() => (undo = true)} onclose={() => (menu = null)} />{/if}
{#if viewing !== null && views.length}<Viewer {views} start={Math.min(viewing, views.length - 1)} onclose={() => (viewing = null)} />{/if}
{#if preview}<PreviewSheet items={preview} onsend={async (_c) => { const list = preview!; preview = null; for (const p of list) await fetchItem(await add(p.file, previewSide(list.length)), "auto"); }} onremove={(i) => (preview = preview!.filter((_, n) => n !== i))} onclose={() => (preview = null)} />{/if}
{#if camera}<Camera onclose={() => (camera = false)} onshot={(f) => { camera = false; void picked([f]); }} />{/if}
{#if gifs}<GifPicker onclose={() => (gifs = false)} onsticker={() => (gifs = false)} onfiles={(f) => { gifs = false; void picked(f); }} />{/if}
{#if picking}<EffectPicker text={draft} selection={[0, 5]} onchange={() => {}} onsend={() => (picking = false)} onclose={() => (picking = false)} />{/if}
{#if screen}<ScreenEffect fx={screen} text="Alles Gute!" ondone={() => (screen = null)} />{/if}

<style>
  .h { display: flex; flex-direction: column; min-height: 100dvh; max-width: 720px; margin: 0 auto; }
  header { padding: 12px 16px; border-bottom: 1px solid var(--line); }
  .log { flex: 1; display: flex; flex-direction: column; gap: 10px; padding: 14px 12px; }
  .msg { display: flex; flex-direction: column; align-items: flex-start; }
  .msg.mine { align-items: flex-end; }
  .bubble { max-width: min(78%, 420px); width: fit-content; padding: 9px 14px; border-radius: 20px; background: var(--panel-2); overflow-wrap: anywhere; }
  .bubble.mine { background: var(--accent); color: var(--accent-ink); }
  .gone { background: none; border: 1px dashed var(--line-2); color: var(--dim); font-style: italic; font-size: 0.875rem; }
  .composer { display: flex; gap: 8px; align-items: flex-end; padding: 10px 12px; }
  .composer textarea { flex: 1; min-width: 0; min-height: 44px; padding: 10px 14px; border-radius: 22px; background: var(--well); border: 1px solid var(--line-2); resize: none; font-size: 16px; }
  .aa, .send { width: 44px; height: 44px; flex: none; border-radius: 50%; display: grid; place-items: center; }
  .send { background: var(--accent); color: var(--accent-ink); }
  .wrap { display: flex; flex-wrap: wrap; gap: 14px; padding: 16px; justify-content: center; }
  .col { display: flex; flex-direction: column; gap: 12px; padding: 16px; align-items: flex-start; }
</style>
