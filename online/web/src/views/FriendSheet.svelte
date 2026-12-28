<script lang="ts">
  import { app, friendOf, removeFriend } from "../lib/state.svelte";
  import { startCall } from "../lib/call.svelte";
  import { createParty } from "../lib/party.svelte";
  import { t } from "../lib/i18n.svelte";
  import { ui } from "../lib/ui.svelte";
  import { go } from "../lib/route.svelte";
  import Sheet from "../lib/Sheet.svelte";
  import Avatar from "../lib/Avatar.svelte";
  import Icon from "../lib/Icon.svelte";
  import MuteRow from "../lib/MuteRow.svelte";
  import FriendTrophies from "../lib/FriendTrophies.svelte";
  import FriendFavourites from "../lib/FriendFavourites.svelte";
  import { setBlock } from "../lib/extras.svelte";
  import { toast } from "../lib/ui.svelte";

  const f = $derived(friendOf(ui.profile));
  const close = () => (ui.profile = "");
  function act(job: () => unknown) { const id = ui.profile; close(); job(); return id; }
  async function block(on: boolean) {
    if (!f || (on && !confirm(t("block.confirm", { name: f.displayName })))) return;
    await setBlock(f.id, on).catch(() => toast(t("err.generic")));
  }
  async function remove() {
    if (!f || !confirm(t("friends.removeConfirm", { name: f.displayName }))) return;
    const id = f.id; close(); await removeFriend(id);
  }
</script>

{#if f}
  <Sheet title={t("friends.profile", { name: f.displayName })} onclose={close}>
    <div class="who">
      <Avatar name={f.displayName} id={f.id} size={88} online={app.online[f.id]} />
      <b>{f.displayName}</b>
      <span>@{f.username}</span>
      <span>{f.devices.length === 1 ? t("friends.device1") : t("friends.devices", { n: f.devices.length })}</span>
    </div>
    {#if !f.blocked}
    <div class="actions">
      <button onclick={() => { const id = f.id; act(() => go("chats/" + id)); }}><Icon name="chat" /><span>{t("friends.message")}</span></button>
      <button onclick={() => { const id = f.id; act(() => startCall(id, false)); }}><Icon name="phone" /><span>{t("chat.audioCall")}</span></button>
      <button onclick={() => { const id = f.id; act(() => startCall(id, true)); }}><Icon name="cam" /><span>{t("chat.videoCall")}</span></button>
      <button onclick={() => { const id = f.id; act(() => { go("party"); createParty([id], false); }); }}><Icon name="party" /><span>{t("party.start")}</span></button>
    </div>
    <FriendTrophies friend={f.id} />
    <FriendFavourites friend={f.id} />
    <MuteRow conv={f.id} />
    {:else}<p class="hint">{t("block.is", { name: f.displayName })}</p>{/if}
    <button class="btn" onclick={() => { const id = f.id; act(() => (ui.safety = id)); }}><Icon name="lock" />{t("chat.safety")}</button>
    <button class="btn" onclick={() => block(!f.blocked)}><Icon name="ban" />{t(f.blocked ? "block.undo" : "block.do")}</button>
    <button class="btn danger" onclick={remove}>{t("friends.remove")}</button>
  </Sheet>
{/if}
