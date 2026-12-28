<script lang="ts">
  // Invitations: make one or several, hand each out as a link, a QR code or a plain code, and see what became of it.
  import qrcode from "qrcode-generator";
  import { api, ApiError } from "./api";
  import { t, errText, when } from "./i18n.svelte";
  import { inviteLink } from "./invite";
  import { toast } from "./ui.svelte";
  import Icon from "./Icon.svelte";

  type Invite = { id: string; note: string; createdAt: number; expiresAt: number; maxUses: number; uses: number; revoked: boolean; needsApproval: boolean; used: boolean };
  let { invites, reload }: { invites: Invite[]; reload: () => Promise<void> } = $props();

  let note = $state("");
  let count = $state(1);
  let uses = $state(1);
  let days = $state(7);
  let approve = $state(true);
  let busy = $state(false);
  let open = $state("");

  // The server keeps only a hash. This tab remembers the codes it made until it is closed or signed out.
  const read = (): Record<string, string> => { try { return JSON.parse(sessionStorage.getItem("invite-codes") ?? "{}"); } catch { return {}; } };
  let codes = $state(read());
  const remember = () => { try { sessionStorage.setItem("invite-codes", JSON.stringify(codes)); } catch { /* only until the next reload */ } };

  const current = $derived(invites.filter((i) => !i.revoked && !i.used && i.expiresAt > Date.now()));
  const past = $derived(invites.filter((i) => !current.includes(i)));
  const stateOf = (i: Invite) => (i.revoked ? "revoked" : i.used ? "used" : i.expiresAt <= Date.now() ? "expired" : i.uses ? "partly" : "open");
  const limit = (v: number, max: number) => Math.min(Math.max(Math.floor(Number(v)) || 1, 1), max);

  async function create(e: Event) {
    e.preventDefault();
    if (busy) return;
    busy = true;
    const many = limit(count, 10);
    let first = "";
    try {
      for (let n = 1; n <= many; n++) {
        const name = note.trim() && many > 1 ? `${note.trim().slice(0, 55)} ${n}` : note.trim();
        const r = await api("POST", "/api/admin/invites", { note: name || undefined, uses: limit(uses, 20), days: limit(days, 30), approve });
        codes[r.id] = r.code;
        first ||= r.id;
      }
      note = ""; count = 1;
    } catch (e) { toast(errText(e instanceof ApiError ? e.code : "generic")); }
    remember();
    if (first) open = first;
    await reload().catch(() => {});
    busy = false;
  }
  async function revoke(i: Invite) {
    if (!confirm(t("inv.revokeConfirm"))) return;
    try { await api("DELETE", "/api/admin/invites/" + i.id); delete codes[i.id]; remember(); await reload(); }
    catch (e) { toast(errText(e instanceof ApiError ? e.code : "generic")); }
  }
  async function copy(s: string, done: string) {
    try { await navigator.clipboard.writeText(s); toast(t(done)); } catch { toast(t("err.generic")); }
  }
  const canShare = typeof navigator.share === "function";
  const share = (code: string) => navigator.share({ title: "Obsydyn", text: t("inv.shareText"), url: inviteLink(code) }).catch(() => {});

  function qr(text: string) {
    const q = qrcode(0, "M");
    q.addData(text);
    q.make();
    const n = q.getModuleCount();
    let d = "";
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
    return { n, d };
  }
</script>

<section class="panel inv">
  <h2>{t("inv.title")}{#if current.length}<span class="count">{current.length}</span>{/if}</h2>
  <p class="quiet">{t("inv.text")}</p>

  <form class="inv-new" onsubmit={create}>
    <label class="field inv-note">{t("inv.who")}<input class="input" bind:value={note} placeholder={t("inv.whoHint")} maxlength="60" /></label>
    <div class="inv-nums">
      <label class="field">{t("inv.count")}<input class="input" type="number" inputmode="numeric" min="1" max="10" bind:value={count} /></label>
      <label class="field">{t("inv.people")}<input class="input" type="number" inputmode="numeric" min="1" max="20" bind:value={uses} /></label>
      <label class="field">{t("admin.days")}<input class="input" type="number" inputmode="numeric" min="1" max="30" bind:value={days} /></label>
    </div>
    <label class="toggle"><span>{t("admin.approve")}<small class="hint">{t("inv.approveHint")}</small></span><input type="checkbox" role="switch" bind:checked={approve} /></label>
    <button class="btn primary" disabled={busy}><Icon name="plus" />{busy ? t("auth.working") : limit(count, 10) > 1 ? t("inv.makeMany", { n: limit(count, 10) }) : t("inv.make")}</button>
  </form>

  {#each current as i (i.id)}
    {@const code = codes[i.id]}
    <article class="ticket" class:open={open === i.id && code}>
      <div class="ticket-top">
        <span class="ticket-ic"><Icon name="key" /></span>
        <span class="meta"><b>{i.note || t("auth.invite")}</b><span>{t("inv.until", { when: when(i.expiresAt) })}, {t(i.needsApproval ? "admin.asks" : "admin.direct")}</span></span>
        <span class="pill {stateOf(i)}">{stateOf(i) === "partly" || i.maxUses > 1 ? t("inv.joined", { n: i.uses, max: i.maxUses }) : t("inv.s.open")}</span>
      </div>
      {#if code}
        <div class="ticket-acts">
          <button class="btn small primary" onclick={() => copy(inviteLink(code), "inv.linkCopied")}><Icon name="copy" />{t("inv.copyLink")}</button>
          {#if canShare}<button class="btn small" onclick={() => share(code)}><Icon name="share" />{t("inv.share")}</button>{/if}
          <button class="btn small" aria-expanded={open === i.id} onclick={() => (open = open === i.id ? "" : i.id)}>{t(open === i.id ? "inv.less" : "inv.more")}</button>
          <button class="btn small danger" onclick={() => revoke(i)}>{t("admin.revoke")}</button>
        </div>
        {#if open === i.id}
          {@const q = qr(inviteLink(code))}
          <div class="ticket-more">
            <svg class="qr" viewBox="-3 -3 {q.n + 6} {q.n + 6}" role="img" aria-label={t("inv.qr")} shape-rendering="crispEdges"><rect x="-3" y="-3" width="100%" height="100%" fill="#fff" /><path d={q.d} fill="#05070d" /></svg>
            <div class="ticket-code">
              <span class="hint">{t("inv.scan")}</span>
              <span class="code-row"><code class="mono">{code}</code><button class="icon-btn" aria-label={t("inv.copyCode")} onclick={() => copy(code, "common.copied")}><Icon name="copy" /></button></span>
              <span class="hint">{t("inv.once")}</span>
            </div>
          </div>
        {/if}
      {:else}
        <div class="ticket-acts"><span class="hint">{t("inv.gone")}</span><button class="btn small danger" onclick={() => revoke(i)}>{t("admin.revoke")}</button></div>
      {/if}
    </article>
  {:else}<p class="quiet">{t("inv.none")}</p>{/each}

  {#if past.length}
    <details class="inv-past">
      <summary>{t("inv.past", { n: past.length })}</summary>
      {#each past as i (i.id)}
        <div class="ticket-top old"><span class="meta"><b>{i.note || t("auth.invite")}</b><span>{t("inv.joined", { n: i.uses, max: i.maxUses })}</span></span><span class="pill {stateOf(i)}">{t("inv.s." + stateOf(i))}</span></div>
      {/each}
    </details>
  {/if}
</section>

<style>
  .inv { gap: 14px; }
  .inv-new { display: grid; gap: 12px; padding: 16px; border-radius: var(--r-m); background: var(--well); }
  .inv-nums { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; align-items: end; }
  .ticket { display: grid; gap: 14px; padding: 16px; border-radius: var(--r-m); background: var(--pane); border: 1px solid var(--line); box-shadow: var(--shine); transition: border-color 0.25s var(--ease); }
  .ticket.open { border-color: color-mix(in srgb, var(--accent) 45%, transparent); }
  .ticket-top { display: flex; align-items: center; gap: 12px; min-width: 0; }
  .ticket-top .meta { display: grid; flex: 1; min-width: 0; }
  .ticket-top .meta b { overflow-wrap: anywhere; }
  .ticket-top .meta span { color: var(--dim); font-size: 0.875rem; }
  .ticket-ic { display: grid; place-items: center; width: 40px; height: 40px; flex: none; border-radius: 12px; color: var(--accent); background: var(--accent-soft); }
  .ticket-acts { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .ticket-acts .danger { margin-left: auto; }
  .ticket-acts .hint { flex: 1 1 200px; }
  .pill { flex: none; padding: 5px 11px; border-radius: var(--r-full); font-size: 0.8125rem; font-weight: 600; color: var(--muted); background: var(--well); white-space: nowrap; }
  .pill.open { color: var(--good); background: color-mix(in srgb, var(--good) 14%, transparent); }
  .pill.partly { color: var(--accent); background: var(--accent-soft); }
  .ticket-more { display: flex; align-items: center; gap: 18px; }
  .qr { width: 148px; height: 148px; flex: none; border-radius: 14px; }
  .ticket-code { display: grid; gap: 6px; min-width: 0; }
  .ticket-code code { font-size: 1.05rem; user-select: all; }
  .inv-past summary { min-height: 44px; display: flex; align-items: center; cursor: pointer; color: var(--muted); }
  .inv-past .old { padding: 10px 0; border-top: 1px solid var(--line); }
  @media (max-width: 520px) {
    .ticket-more { flex-direction: column; align-items: stretch; }
    .qr { width: min(220px, 100%); height: auto; align-self: center; }
  }
</style>
