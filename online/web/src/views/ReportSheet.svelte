<script lang="ts">
  // Report or block a person. What goes to the owner (and the parents) is exactly what is shown here.
  import { onMount } from "svelte";
  import { app } from "../lib/state.svelte";
  import { t, clock, dayLabel, errText } from "../lib/i18n.svelte";
  import { api, ApiError } from "../lib/api";
  import { toast } from "../lib/ui.svelte";
  import { manage } from "../lib/manage.svelte";
  import Sheet from "../lib/Sheet.svelte";
  import Avatar from "../lib/Avatar.svelte";

  interface P { id: string; username: string; displayName: string }
  const REASONS = ["insult", "threat", "contact", "content", "other"];
  let people = $state<P[]>([]);
  let loading = $state(true);
  let who = $state(manage.report === "pick" ? "" : manage.report);
  let reason = $state("insult");
  let note = $state("");
  let chosen = $state<Record<string, boolean>>({});
  let toParent = $state(true);
  let busy = $state(false);
  const person = $derived(people.find((p) => p.id === who));
  // what is readable on this device right now; nothing is sent unless it is ticked
  const messages = $derived((app.convs[who] ?? []).filter((m) => !m.bad && m.text).slice(-20));
  const picked = $derived(messages.filter((m) => chosen[m.id]));
  const close = () => (manage.report = "");

  onMount(() => {
    api<{ people: P[] }>("GET", "/api/report/people").then((r) => (people = r.people)).catch(() => {}).finally(() => (loading = false));
  });

  async function send() {
    busy = true;
    try {
      await api("POST", "/api/report", { userId: who, reason, note, messages: picked.map((m) => ({ at: m.at, mine: m.mine, text: m.text })), toParent: !!manage.st?.managed && toParent });
      toast(t("report.sent"));
      close();
    } catch (e) { toast(errText(e instanceof ApiError ? e.code : "network")); }
    busy = false;
  }
  async function block() {
    if (!person || !confirm(t("report.blockConfirm", { name: person.displayName }))) return;
    try { await api("POST", "/api/blocks", { userId: who }); toast(t("report.blocked", { name: person.displayName })); }
    catch (e) { toast(errText(e instanceof ApiError ? e.code : "network")); }
  }
</script>

<Sheet title={t("report.title")} onclose={close}>
  {#if !person}
    <p class="hint">{loading ? t("common.loading") : people.length ? t("report.who") : t("report.nobody")}</p>
    {#each people as p (p.id)}
      <button class="row-item compact pick" onclick={() => (who = p.id)}><Avatar name={p.displayName} id={p.id} size={32} /><span class="meta"><b>{p.displayName}</b><span>@{p.username}</span></span></button>
    {/each}
  {:else}
    <div class="row-item compact"><Avatar name={person.displayName} id={person.id} size={32} /><span class="meta"><b>{person.displayName}</b><span>@{person.username}</span></span></div>
    <label class="field"><span>{t("report.reason")}</span>
      <select bind:value={reason}>{#each REASONS as r}<option value={r}>{t("report.r." + r)}</option>{/each}</select>
    </label>
    <label class="field"><span>{t("report.note")}</span><textarea bind:value={note} maxlength="500" rows="3"></textarea></label>
    {#if messages.length}
      <p>{t("report.messages")}</p>
      <div class="msgs">
        {#each messages as m (m.id)}
          <label class="msg"><input type="checkbox" bind:checked={chosen[m.id]} /><span><small>{m.mine ? t("report.me") : person.displayName} · {dayLabel(m.at)} {clock(m.at)}</small>{m.text}</span></label>
        {/each}
      </div>
    {/if}
    {#if manage.st?.managed}
      <label class="msg"><input type="checkbox" bind:checked={toParent} /><span>{t("report.toParent")}</span></label>
    {/if}
    <p class="hint">{t("report.preview", { n: picked.length })}</p>
    <button class="btn primary" disabled={busy} onclick={send}>{t("report.send")}</button>
    <button class="btn danger" onclick={block}>{t("report.block")}</button>
  {/if}
  <p class="hint">{t("info.help")}</p>
</Sheet>

<style>
  .pick { width: 100%; text-align: left; background: none; border: 0; color: inherit; cursor: pointer; }
  .field { display: flex; flex-direction: column; gap: 6px; }
  select, textarea { font: inherit; color: inherit; background: rgba(255, 255, 255, 0.07); border: 1px solid rgba(255, 255, 255, 0.12); border-radius: 14px; padding: 11px 14px; min-height: 44px; }
  select option { color: #0a0c12; }
  .msgs { display: flex; flex-direction: column; gap: 6px; max-height: 240px; overflow: auto; }
  .msg { display: flex; gap: 12px; align-items: flex-start; min-height: 44px; padding: 8px 0; }
  .msg input { width: 20px; height: 20px; flex: none; }
  .msg span { display: flex; flex-direction: column; overflow-wrap: anywhere; min-width: 0; }
  small { opacity: 0.65; }
</style>
