<script lang="ts">
  import { app, friendOf, groupOf, leaveGroup, clearConversation } from "../lib/state.svelte";
  import { safetyNumber, approvedOnly } from "../lib/crypto";
  import { t } from "../lib/i18n.svelte";
  import { ui } from "../lib/ui.svelte";
  import { go } from "../lib/route.svelte";
  import Sheet from "../lib/Sheet.svelte";
  import Avatar from "../lib/Avatar.svelte";
  import MuteRow from "../lib/MuteRow.svelte";
  import { manage } from "../lib/manage.svelte";
  import { trust, match } from "../lib/trustui.svelte";

  const f = $derived(friendOf(ui.safety));
  const g = $derived(groupOf(ui.safety));
  const digits = $derived(f ? safetyNumber(approvedOnly(app.devices).map((d) => d.pub), f.devices.map((d) => d.pub)).split(" ") : []);
  const close = () => (ui.safety = "");
  async function clear() {
    if (!confirm(t("chat.clearConfirm"))) return;
    await clearConversation(ui.safety); close();
  }
  async function leave() {
    if (!g || !confirm(t("chats.leaveConfirm", { name: g.name }))) return;
    const id = g.id; close(); go("chats"); await leaveGroup(id);
  }
</script>

{#if f || g}
  <Sheet title={g ? g.name : t("chat.safety")} onclose={close}>
    {#if f}
      <div class="safety">{#each digits as d}<span>{d}</span>{/each}</div>
      <p class="hint">{t("chat.safetyHelp", { name: f.displayName })}</p>
      {#if trust.book[f.id]?.checked && !trust.book[f.id]?.held}<p class="hint" role="status">{t("trust.compared")}</p>
      {:else if trust.book[f.id]}<button class="btn" onclick={() => match(f.id)}>{t("trust.matched")}</button>{/if}
    {:else if g}
      <h3>{t("chats.members")}</h3>
      {#each g.members as m (m.id)}
        <div class="row-item compact"><Avatar name={m.displayName} id={m.id} size={32} /><span class="meta"><b>{m.displayName}</b><span>@{m.username}</span></span></div>
      {/each}
      <p class="hint">{t("chat.groupSafety")}</p>
      <MuteRow conv={g.id} />
    {/if}
    <p class="hint">{t("chat.retention", { days: app.retentionDays })}</p>
    <button class="btn" onclick={clear}>{t("chat.clear")}</button>
    {#if f}<button class="btn" onclick={() => { const id = f.id; close(); manage.report = id; }}>{t("report.open")}</button>{/if}
    {#if g}<button class="btn danger" onclick={leave}>{g.owner === app.user?.id ? t("chats.delete") : t("chats.leave")}</button>{/if}
  </Sheet>
{/if}
