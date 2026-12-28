<script lang="ts">
  import { tick, untrack } from "svelte";
  import { app, friendOf, groupOf, convName, nameOf, openConversation, sendText, retrySend, setDraft, sendTyping, createGroup } from "../lib/state.svelte";
  import { keyOf, type Msg } from "../lib/msgs";
  import { linkParts } from "../lib/links";
  import { darePath, splitDare } from "../lib/game/dare";
  import { dares } from "../lib/game/dares.svelte";
  import DareCard from "../lib/game/DareCard.svelte";
  import PcGameCard from "../lib/game/PcGameCard.svelte";
  import SendGame from "../lib/game/SendGame.svelte";
  import type { PlayGame } from "../lib/media/payload";
  import { startCall } from "../lib/call.svelte";
  import { iosApp } from "../lib/platform";
  import { ApiError } from "../lib/api";
  import { t, errText, when, clock, dayLabel } from "../lib/i18n.svelte";
  import { route, go } from "../lib/route.svelte";
  import { ui, toast } from "../lib/ui.svelte";
  import Avatar from "../lib/Avatar.svelte";
  import Icon from "../lib/Icon.svelte";
  import Empty from "../lib/Empty.svelte";
  import Skeleton from "../lib/Skeleton.svelte";
  import Sheet from "../lib/Sheet.svelte";
  import TrustLine from "../lib/TrustLine.svelte";
  import Picker from "../lib/Picker.svelte";
  import { isMuted, setBlock } from "../lib/extras.svelte";
  import { planning, loadPlans } from "../lib/plans.svelte";
  import ChatSwitch from "./ChatSwitch.svelte";
  import GameNight from "./GameNight.svelte";
  import { react, summary } from "../lib/state.svelte";
  import { media, show, hideAll, load, pause, cancel, blobOf, waitingFor, sendMedia, deleting, deleteSoon, undoDelete } from "../lib/media/media.svelte";
  import { prepare, PrepareError, type Prepared } from "../lib/media/prepare";
  import { press } from "../lib/media/press";
  import { MAX_ITEMS, type MediaItem } from "../lib/media/types";
  import { REACTIONS, type Reaction } from "../lib/media/payload";
  import { mt } from "../lib/media/medialang";
  import AttachMenu from "../lib/media/AttachMenu.svelte";
  import MediaBubble from "../lib/media/MediaBubble.svelte";
  import MessageMenu from "../lib/media/MessageMenu.svelte";
  import MIcon from "../lib/media/MIcon.svelte";
  import UndoBar from "../lib/media/UndoBar.svelte";
  import Viewer, { type View } from "../lib/media/Viewer.svelte";
  import PreviewSheet from "../lib/media/PreviewSheet.svelte";
  import Camera from "../lib/media/Camera.svelte";
  import GifPicker from "../lib/media/GifPicker.svelte";
  import Sticker from "../lib/stickers/Sticker.svelte";
  import type { StickerId } from "../lib/stickers/ids";
  import EffectText from "../lib/effects/EffectText.svelte";
  import BubbleEffect from "../lib/effects/BubbleEffect.svelte";
  import ScreenEffect from "../lib/effects/ScreenEffect.svelte";
  import EffectPicker from "../lib/effects/EffectPicker.svelte";
  import { shift, trimmed, type Fx, type ScreenFx } from "../lib/effects/model";

  const played = new Set<string>();
  let loading = $state("");
  /** which chat has its game nights folded open */
  let nights = $state("");
  loadPlans().catch(() => {});
  let scroller = $state<HTMLElement>();
  let box = $state<HTMLTextAreaElement>();
  let making = $state(false);
  let groupName = $state("");
  let chosen = $state<string[]>([]);

  const id = $derived(route.name === "chats" ? route.id : "");
  const group = $derived(groupOf(id));
  const friend = $derived(friendOf(id));
  const known = $derived(!!(group || friend));
  const msgs = $derived(app.convs[id] ?? []);
  const text = $derived(app.drafts[id] ?? "");
  const lastKey = $derived(msgs.length ? keyOf(msgs[msgs.length - 1]) : "");
  /** reading the end: then new things, the keyboard and a growing input keep it in view */
  let atEnd = true;
  let now = $state(Date.now());
  const writing = $derived(!!friend && (app.typing[id] ?? 0) > now);
  $effect(() => {
    if (!app.typing[id]) return;
    now = Date.now();
    const timer = setTimeout(() => (now = Date.now()), Math.max(0, app.typing[id] - Date.now()) + 50);
    return () => clearTimeout(timer);
  });
  const toEnd = () => scroller?.scrollTo({ top: scroller.scrollHeight });
  const scrolled = () => { if (scroller) atEnd = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 80; };
  $effect(() => {
    if (!scroller || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(() => { if (atEnd) toEnd(); });
    watch.observe(scroller);
    return () => watch.disconnect();
  });
  // groups always show up, friends once there is a message; friends without one follow below
  const convs = $derived([...app.groups.map((g) => g.id), ...app.friends.map((f) => f.id)]
    .sort((a, b) => (app.last[b]?.at ?? 0) - (app.last[a]?.at ?? 0)));

  $effect(() => {
    const conv = id;
    if (!conv || !known) return;
    untrack(() => {
      loading = conv;
      atEnd = true;
      // what is kept is on screen already; without a connection that is no reason to complain
      openConversation(conv).catch(() => { if (!app.convs[conv]?.length) toast(t("err.generic")); }).finally(() => { if (loading === conv) loading = ""; });
    });
  });
  $effect(() => {
    lastKey; writing;
    const own = msgs.at(-1)?.status === "sending";
    if (atEnd || own) tick().then(toEnd);
  });

  // the writing line grows with its text; browsers without field-sizing (iOS before 26.2) need the height set
  const sizes = typeof CSS !== "undefined" && CSS.supports?.("field-sizing", "content");
  $effect(() => {
    text;
    if (sizes || !box) return;
    box.style.height = "auto";
    box.style.height = box.scrollHeight + 2 + "px";
  });

  const failed = (err: unknown) => toast(errText(err instanceof ApiError ? err.code : "generic"));

  // ---- media, effects, delete: the parts are in lib/media and lib/effects -----------------
  /** effects of what is being written, by chat */
  let effects = $state<Record<string, Fx>>({});
  let picking = $state<[number, number] | null>(null);
  let gifs = $state(false);
  let camera = $state(false);
  /** what waits in the preview, and for which chat */
  let preview = $state.raw<{ conv: string; items: Prepared[]; busy: boolean } | null>(null);
  let menu = $state.raw<{ conv: string; m: Msg; rect: DOMRect } | null>(null);
  let viewing = $state.raw<{ items: MediaItem[]; start: number } | null>(null);
  let screen = $state.raw<{ fx: ScreenFx; text: string } | null>(null);
  /** a tapped sticker plays again */
  let replays = $state<Record<string, number>>({});

  $effect(() => { id; return () => { hideAll(); menu = null; viewing = null; screen = null; picking = null; gifs = false; camera = false; }; });
  $effect(() => {
    // `known` counts too: after a reload the kept messages can be there before the friends are
    const conv = id, list = msgs, there = !!known;
    list.length;
    untrack(() => { if (conv && there) show(conv, list); });
  });
  $effect(() => {
    lastKey;
    untrack(() => {
      const m = msgs.at(-1);
      // once per message that arrives while one looks
      if (!m?.fx?.s || !m.fresh || m.at < performance.timeOrigin - 5000 || played.has(keyOf(m))) return;
      played.add(keyOf(m));
      screen = { fx: m.fx.s, text: m.text };
    });
  });

  async function pick(files: File[]) {
    const conv = id;
    if (files.length > MAX_ITEMS) toast(mt("att.max", { n: MAX_ITEMS }));
    preview = { conv, items: [], busy: true };
    const items: Prepared[] = [];
    for (const file of files.slice(0, MAX_ITEMS)) {
      try { items.push(await prepare(file)); }
      catch (e) { toast(mt(e instanceof PrepareError && e.code === "tooBig" ? "att.tooBig" : "att.type")); }
      if (!preview) return; // closed meanwhile
    }
    preview = items.length ? { conv, items, busy: false } : null;
  }
  function sendPicked(caption: string) {
    const p = preview!;
    preview = null;
    atEnd = true;
    sendMedia(p.conv, p.items, caption).catch(failed);
  }
  function sendSticker(sticker: StickerId) {
    gifs = false;
    atEnd = true;
    sendText(id, "", { sticker }).catch(failed);
  }
  let sending = $state(false);
  function sendGame(pg: PlayGame) {
    sending = false;
    atEnd = true;
    sendText(id, "", { pg }).catch(failed);
  }
  const openFx = () => (picking = [box?.selectionStart ?? 0, box?.selectionEnd ?? 0]);
  const pasted = (e: ClipboardEvent) => {
    const files = [...(e.clipboardData?.files ?? [])].filter((f) => /^(image|video)\//.test(f.type));
    if (files.length) { e.preventDefault(); void pick(files); }
  };
  const dragged = (e: DragEvent) => { if (known && !friend?.blocked && e.dataTransfer?.types.includes("Files")) e.preventDefault(); };
  function dropped(e: DragEvent) {
    const files = [...(e.dataTransfer?.files ?? [])];
    if (!known || friend?.blocked || !files.length) return;
    e.preventDefault();
    void pick(files);
  }
  const reactTo = (conv: string, m: Msg, r: Reaction) => react(conv, m, r).catch(() => toast(mt("msg.reactFailed")));
  const views = $derived<View[]>((viewing?.items ?? []).filter((i) => media.urls[i.id]).map((i) => ({ url: media.urls[i.id]!, kind: i.kind, mime: i.mime, blob: () => blobOf(i) })));
  const openViewer = (items: MediaItem[], i: number) => (viewing = { items, start: items.slice(0, i).filter((x) => media.urls[x.id]).length });
  /** the reactions on a message: which, how often, and whether mine is among them */
  const reactions = (m: Msg) => REACTIONS.map((r) => ({ r, n: Object.values(m.rx ?? {}).filter((x) => x === r).length, mine: m.rx?.[app.user!.id] === r })).filter((x) => x.n);

  function send(e?: Event, chosen?: Fx) {
    e?.preventDefault();
    const fx = chosen ?? effects[id];
    const { text: body, ranges } = trimmed(text, fx?.r ?? []);
    const dare = dares[id];
    if (!body && !dare) return;
    atEnd = true;
    setDraft(id, "");
    delete dares[id];
    delete effects[id];
    const out: Fx = { ...(ranges.length ? { r: ranges } : {}), ...(fx?.b ? { b: fx.b } : {}), ...(fx?.s ? { s: fx.s } : {}) };
    sendText(id, dare ? `${body} ${location.origin}/${darePath(dare)}`.trim() : body, out.r || out.b || out.s ? { fx: out } : {}).catch(failed);
  }
  function typed(e: Event) {
    const v = (e.currentTarget as HTMLTextAreaElement).value;
    const fx = effects[id];
    if (fx?.r) effects[id] = { ...fx, r: shift(fx.r, text, v) };
    setDraft(id, v);
    if (v.trim()) sendTyping(id);
  }
  const key = (e: KeyboardEvent) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) send(e); };

  async function make(e: Event) {
    e.preventDefault();
    try {
      const gid = await createGroup(groupName.trim(), chosen);
      making = false; groupName = ""; chosen = [];
      go("chats/" + gid);
    } catch (err) { toast(errText(err instanceof ApiError ? err.code : "generic")); }
  }
  const newDay = (i: number) => i === 0 || new Date(msgs[i].at).toDateString() !== new Date(msgs[i - 1].at).toDateString();
</script>

<div class="chats" class:open={known}>
  <div class="conv-list">
    <ChatSwitch on="chats">
      <h1 class="sr">{t("chats.title")}</h1>
      <button class="btn small new-group" title={t("chats.newGroup")} onclick={() => (making = true)}><Icon name="group" /><span>{t("chats.newGroup")}</span></button>
    </ChatSwitch>
    {#if app.loading}<Skeleton rows={6} />
    {:else}
      <TrustLine />
      <nav class="panel flush" aria-label={t("chats.title")}>
        {#each convs as c (c)}
          <a class="row-item" class:on={c === id} href={"#/chats/" + c} aria-current={c === id ? "page" : undefined}>
            <Avatar name={convName(c)} id={c} size={46} group={!!groupOf(c)} online={app.online[c]} />
            <span class="meta"><b>{convName(c)}{#if isMuted(c)}<span class="muted-ic" title={t("mute.on")}><Icon name="mute" /></span>{/if}</b>
              <span>{#if app.last[c]}{app.last[c].mine ? t("chat.you") + ": " : groupOf(c) ? nameOf(app.last[c].from) + ": " : ""}{app.last[c].bad ? t("chat.undecryptable") : summary(app.last[c])}{:else if groupOf(c)}{t("chats.groupPeople", { n: groupOf(c)!.members.length })}{:else}{t("chat.empty")}{/if}</span></span>
            <span class="side">{#if app.last[c]}<time>{when(app.last[c].at)}</time>{/if}{#if app.unread[c]}<span class="count">{app.unread[c]}</span>{/if}</span>
          </a>
        {:else}<Empty icon="chat" text={t("chats.none")} />{/each}
      </nav>
    {/if}
  </div>

  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <section class="thread" aria-label={known ? convName(id) : t("chats.title")} ondragover={dragged} ondrop={dropped}>
    {#if known}
      <header class="thread-head">
        <a class="icon-btn back" href="#/chats" aria-label={t("chat.back")}><Icon name="back" /></a>
        <Avatar name={convName(id)} {id} size={40} group={!!group} online={app.online[id]} />
        <span class="meta"><b>{convName(id)}</b>{#if !app.connected && !app.loading}<span role="status">{t("conn.offline")}</span>{:else}<span><Icon name="lock" /><span class="long">{t("chat.e2e")}</span><span class="short">{t("chat.e2eShort")}</span></span>{/if}</span>
        {#if friend && !friend.blocked}
          {#if iosApp() && !group}<a class="icon-btn" aria-label={t("safari.open")} title={t("safari.open")} href={"x-safari-" + location.origin + "/#/chats/" + id}><Icon name="globe" /></a>{/if}
          <button class="icon-btn" aria-label={t("chat.audioCall")} onclick={() => startCall(id, false)}><Icon name="phone" /></button>
          <button class="icon-btn" aria-label={t("chat.videoCall")} onclick={() => startCall(id, true)}><Icon name="cam" /></button>
        {/if}
        {#if !friend?.blocked}
          <button class="icon-btn nights-btn" aria-label={t("plan.title")} aria-expanded={nights === id} onclick={() => (nights = nights === id ? "" : id)}><Icon name="clock" />{#if planning.plans.some((p) => p.conv === id)}<span class="planned" aria-hidden="true"></span>{/if}</button>
        {/if}
        <button class="icon-btn" aria-label={friend ? t("chat.safety") : t("chats.members")} onclick={() => (ui.safety = id)}><Icon name={friend ? "lock" : "users"} /></button>
      </header>
      {#if nights === id && !friend?.blocked}<div class="nights-drawer">{#key id}<GameNight conv={id} />{/key}</div>{/if}
      <div class="messages" bind:this={scroller} onscroll={scrolled} role="log" aria-live="polite">
        {#if loading === id && !msgs.length}<Skeleton rows={3} />
        {:else if !msgs.length}<Empty icon="chat" text={t("chat.empty")} />{/if}
        {#each msgs as m, i (keyOf(m))}
          {#if newDay(i)}<p class="day">{dayLabel(m.at)}</p>{/if}
          <div class="msg" class:mine={m.mine} class:fresh={m.fresh}>
            {#if group && !m.mine && (i === 0 || msgs[i - 1].from !== m.from)}<span class="from">{nameOf(m.from)}</span>{/if}
            {#if m.gone}<p class="bubble gone">{t("msg.deleted")}</p>
            {:else if deleting.now?.conv === id && deleting.now.key === keyOf(m)}<UndoBar onundo={undoDelete} />
            {:else}
              <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
              <div class="content" data-wrap role="group" tabindex="0" use:press={(rect) => (menu = { conv: id, m, rect })}>
                {#if m.sticker}
                  <button type="button" class="stickerbtn" onclick={() => (replays[keyOf(m)] = (replays[keyOf(m)] ?? 0) + 1)}>{#key replays[keyOf(m)]}<Sticker id={m.sticker} />{/key}</button>
                {:else}
                  {#if m.media}
                    <MediaBubble items={m.media} mine={m.mine} name={m.mine ? waitingFor(id, m) || convName(id) : nameOf(m.from)} states={media.states} urls={media.urls}
                      onopen={(n) => openViewer(m.media!, n)} onload={(item) => load(id, m, item)} onpause={pause} oncancel={cancel} />
                  {/if}
                  {#if m.pg}<PcGameCard game={m.pg} />{/if}
                  {#if m.bad || m.text}
                    {#if m.fx?.b}<BubbleEffect fx={m.fx.b} mine={m.mine} fresh={m.fresh}>{@render bubble(m)}</BubbleEffect>{:else}{@render bubble(m)}{/if}
                  {/if}
                {/if}
              </div>
              {#if m.rx}
                <div class="rx">
                  {#each reactions(m) as x (x.r)}
                    <button type="button" class:on={x.mine} aria-pressed={x.mine} aria-label={mt("msg.react." + x.r) + " " + x.n} onclick={() => reactTo(id, m, x.r)}><MIcon name={x.r} />{#if x.n > 1}<span>{x.n}</span>{/if}</button>
                  {/each}
                </div>
              {/if}
              {#if m.media && waitingFor(id, m)}<span class="waits">{mt("media.waiting", { name: waitingFor(id, m) })}</span>{/if}
            {/if}
            <span class="foot">
              <time>{clock(m.at)}</time>
              {#if m.mine && m.status}
                <span class="state {m.status}" role="img" aria-label={t("chat." + m.status)} title={t("chat." + m.status)}>
                  <svg viewBox="0 0 20 12" aria-hidden="true">
                    {#if m.status === "sending"}<circle cx="10" cy="6" r="4.6" /><path d="M10 3.6V6l1.8 1.2" />
                    {:else if m.status === "sent"}<path d="M6 6.4l2.8 2.8L14.6 3" />
                    {:else if m.status === "delivered"}<path d="M2.5 6.4l2.8 2.8L11.1 3M9.6 8.6l.6.6L16 3" />
                    {:else}<circle cx="10" cy="6" r="4.6" /><path d="M10 3.6v2.8M10 8.3v.1" />{/if}
                  </svg>
                </span>
              {/if}
              {#if m.status === "failed"}<button type="button" class="again" onclick={() => retrySend(id)}>{t("chat.retry")}</button>{/if}
            </span>
          </div>
        {/each}
        {#if writing}<p class="typing">{t("chat.typing", { name: friend!.displayName })}<i></i><i></i><i></i></p>{/if}
      </div>
      {#if friend?.blocked}
      <div class="blocked-note"><span>{t("block.is", { name: friend.displayName })}</span><button class="btn small" onclick={() => setBlock(id, false).catch(() => toast(t("err.generic")))}>{t("block.undo")}</button></div>
      {:else}
      <TrustLine who={group ? group.members.map((m) => m.id) : [id]} />
      {#if dares[id]}<DareCard dare={dares[id]!} onremove={() => delete dares[id]} />{/if}
      <form class="composer" onsubmit={send}>
        <AttachMenu onfiles={pick} oncamera={() => (camera = true)} ongif={() => (gifs = true)} onfx={openFx} ongame={() => (sending = true)} />
        <textarea rows="1" bind:this={box} enterkeyhint="send" value={text} oninput={typed} onkeydown={key} onpaste={pasted} placeholder={t("chat.placeholder")} aria-label={t("chat.placeholder")} maxlength="2000"></textarea>
        <!-- pressing it must not take the focus, or a phone closes its keyboard after every message -->
        <button class="send" use:press={openFx} aria-label={t("chat.send")} disabled={!text.trim() && !dares[id]} onpointerdown={(e) => e.preventDefault()}><Icon name="send" /></button>
      </form>
      {/if}
    {:else}
      <Empty icon="chat" text={t("chats.select")} />
    {/if}
  </section>
</div>

{#snippet bubble(m: Msg)}
  {@const said = m.bad ? { text: "" } : splitDare(m.text, location.origin)}
  <p class="bubble" class:mine={m.mine} class:bad={m.bad}>{#if m.bad}{t("chat.undecryptable")}{:else if m.fx?.r}<EffectText text={said.text} ranges={m.fx.r} />{:else}{#each linkParts(said.text) as part}{#if part.href}<a href={part.href} target="_blank" rel="noopener noreferrer">{part.text}</a>{:else}{part.text}{/if}{/each}{/if}{#if said.dare}<DareCard dare={said.dare} />{/if}</p>
{/snippet}

{#if menu}
  {@const at = menu}
  <MessageMenu anchor={at.rect} mine={at.m.mine} canCopy={!!at.m.text && !at.m.bad} canDeleteAll={at.m.mine && !at.m.bad && !friend?.blocked}
    chosen={at.m.rx?.[app.user!.id] as Reaction | undefined}
    oncopy={() => navigator.clipboard.writeText(at.m.text).then(() => toast(t("common.copied"))).catch(() => toast(t("err.generic")))}
    onreact={at.m.bad || friend?.blocked || at.m.status === "sending" || at.m.status === "failed" ? undefined : (r) => reactTo(at.conv, at.m, r)}
    ondeleteme={() => deleteSoon(at.conv, at.m, false)} ondeleteall={() => deleteSoon(at.conv, at.m, true)} onclose={() => (menu = null)} />
{/if}
{#if viewing && views.length}<Viewer {views} start={Math.min(viewing.start, views.length - 1)} onclose={() => (viewing = null)} />{/if}
{#if preview}<PreviewSheet items={preview.items} busy={preview.busy} onsend={sendPicked} onclose={() => (preview = null)}
  onremove={(i) => (preview = preview!.items.length > 1 ? { ...preview!, items: preview!.items.filter((_, n) => n !== i) } : null)} />{/if}
{#if camera}<Camera onclose={() => (camera = false)} onshot={(f) => { camera = false; void pick([f]); }} />{/if}
{#if sending}<SendGame onclose={() => (sending = false)} onpick={sendGame} />{/if}
{#if gifs}<GifPicker onclose={() => (gifs = false)} onsticker={sendSticker} onfiles={(f) => { gifs = false; void pick(f); }} />{/if}
{#if picking}<EffectPicker {text} selection={picking} fx={effects[id]} onchange={(fx) => (effects[id] = fx)} onsend={(fx) => { picking = null; send(undefined, fx); }} onclose={() => (picking = null)} />{/if}
{#if screen}<ScreenEffect fx={screen.fx} text={screen.text} ondone={() => (screen = null)} />{/if}

{#if making}
  <Sheet title={t("chats.newGroup")} onclose={() => (making = false)}>
    <form class="stack" onsubmit={make}>
      <div class="field"><label for="gn">{t("chats.groupName")}</label><input id="gn" class="input" bind:value={groupName} maxlength="40" required /></div>
      <h3>{t("chats.pick")}</h3>
      {#if app.friends.length}<Picker people={app.friends} bind:chosen max={7} />{:else}<p class="hint">{t("party.noFriends")}</p>{/if}
      <button class="btn primary big" disabled={!groupName.trim() || !chosen.length}>{t("chats.createGroup")}</button>
    </form>
  </Sheet>
{/if}

<style>
  /* only what arrives while one looks moves into place; an opened chat simply is there */
  .msg { animation: none; }
  .msg.fresh { animation: enter 0.25s var(--spring-soft) backwards; }
  .bubble a { color: inherit; text-decoration: underline; text-underline-offset: 2px; }
  .foot { display: flex; align-items: center; gap: 2px; }
  .content { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; width: 100%; min-width: 0; }
  .msg.mine .content { align-items: flex-end; }
  .content:focus-visible { outline-offset: 0; border-radius: 14px; }
  .bubble.gone { background: none; border: 1px dashed var(--line-2); color: var(--dim); font-style: italic; font-size: 0.875rem; }
  .stickerbtn { padding: 0; max-width: 100%; }
  /* a 44 px tap target with the 40x32 pill drawn inside; the margins take the extra back, so no row moves */
  .rx { display: flex; flex-wrap: wrap; gap: 0; margin: -5px -2px -6px; }
  .rx button { position: relative; isolation: isolate; display: flex; align-items: center; justify-content: center; gap: 3px; min-width: 44px; min-height: 44px; padding: 0 12px; background: none; border: 0; font-size: 0.75rem; }
  .rx button::before { content: ""; position: absolute; inset: 6px 2px; z-index: -1; border-radius: var(--r-full); background: var(--panel-3); border: 1px solid var(--line-2); }
  .rx button.on::before { background: var(--accent-soft); border-color: var(--accent); }
  .rx button :global(svg) { width: 17px; height: 17px; }
  .waits { font-size: 0.72rem; color: var(--dim); }
  .foot time { padding-right: 2px; }
  .state { display: inline-flex; color: var(--dim); }
  .state svg { width: 20px; height: 12px; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
  .state.delivered { color: var(--accent); }
  .state.failed { color: var(--bad); }
  .again { background: none; border: 0; padding: 4px 6px; font: inherit; font-size: 0.75rem; color: var(--ink); text-decoration: underline; cursor: pointer; }
  .typing { display: flex; align-items: center; gap: 3px; color: var(--muted); font-size: 0.8rem; padding: 4px 6px; }
  .typing i { width: 4px; height: 4px; border-radius: 50%; background: currentColor; animation: blink 1.2s infinite; }
  .typing i:first-of-type { margin-left: 3px; }
  .typing i:nth-of-type(2) { animation-delay: 0.2s; }
  .typing i:nth-of-type(3) { animation-delay: 0.4s; }
  @keyframes blink { 0%, 60%, 100% { opacity: 0.25; } 30% { opacity: 1; } }
  @media (prefers-reduced-motion: reduce) { .msg.fresh, .typing i { animation: none; } }
</style>
