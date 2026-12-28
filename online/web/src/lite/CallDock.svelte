<script lang="ts">
  // A running call or party, docked at the bottom left. Only buttons: the calls themselves are untouched.
  import { friendOf } from "../lib/state.svelte";
  import { party, room, toggleMute as partyMute, toggleCamera as partyCamera, toggleShare as partyShare, leaveParty } from "../lib/party.svelte";
  import { call, hangup, toggleMute as callMute, toggleCamera as callCamera, toggleShare as callShare } from "../lib/call.svelte";
  import { go } from "../lib/route.svelte";
  import { t } from "../lib/i18n.svelte";
  import Icon from "../lib/Icon.svelte";
  import { voice } from "../lib/voice/voice.svelte";

  const inCall = $derived(call.phase !== "idle");
  const on = $derived(inCall ? call : party);
  const clock = $derived(`${String(Math.floor(call.seconds / 60)).padStart(2, "0")}:${String(call.seconds % 60).padStart(2, "0")}`);
  const title = $derived(inCall ? friendOf(call.peerId)?.displayName ?? t("call.title") : t("party.title"));
  const line = $derived(inCall ? (call.phase === "active" ? clock : t("call.title")) : `${room()?.members.filter((m) => m.joined).length ?? 1}/5`);
</script>

<aside class="dockcall" aria-label={title}>
  <button class="who" onclick={() => (inCall ? (call.mini = false) : go("party"))}><i></i><span><b>{title}</b><small>{line}{#if voice.live} · {t("voice.mark")}{/if}{#if inCall && call.peerVoice} · {t("voice.peer", { name: title })}{/if}</small></span></button>
  <div>
    <button aria-label={t(on.muted ? "desk.unmute" : "desk.mute")} title={t(on.muted ? "desk.unmute" : "desk.mute")} class:off={on.muted} onclick={() => (inCall ? callMute() : partyMute())}><Icon name={on.muted ? "micoff" : "mic"} /></button>
    <button aria-label={t("desk.camera")} title={t("desk.camera")} class:lit={on.camera} onclick={() => (inCall ? callCamera() : partyCamera())}><Icon name={on.camera ? "cam" : "camoff"} /></button>
    <button aria-label={t("desk.share")} title={t("desk.share")} class:lit={on.sharing} onclick={() => (inCall ? callShare() : partyShare())}><Icon name="screen" /></button>
    <button aria-label={t("desk.leave")} title={t("desk.leave")} class="end" onclick={() => (inCall ? hangup() : leaveParty())}><Icon name="hangup" /></button>
  </div>
</aside>

<style>
  .dockcall { position: fixed; left: var(--dock-left); bottom: 10px; width: var(--dock-width); z-index: 35; display: grid; gap: 8px; padding: 10px; border-radius: 18px; background: rgb(20 24 42 / 95%); border: 1px solid rgb(255 255 255 / 14%); box-shadow: 0 18px 50px rgb(0 0 0 / 50%); }
  .who { display: flex; flex-direction: row; justify-content: flex-start; align-items: center; gap: 10px; padding: 2px 4px; background: none; border: 0; color: inherit; font: inherit; text-align: left; min-width: 0; }
  .who i { width: 9px; height: 9px; flex: none; border-radius: 50%; background: var(--good); box-shadow: 0 0 10px var(--good); }
  .who span { display: grid; min-width: 0; line-height: 1.25; }
  .who b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.9rem; }
  small { color: var(--muted); }
  div { display: flex; gap: 6px; }
  div button { flex: 1; min-height: 36px; border-radius: 11px; border: 1px solid transparent; background: rgb(255 255 255 / 8%); color: inherit; display: grid; place-items: center; }
  div button:hover { background: rgb(255 255 255 / 15%); }
  div button.lit { background: var(--accent); color: var(--accent-ink, #0b1020); }
  div button.off { color: var(--bad); }
  div button.end { background: var(--bad); color: #fff; }
</style>
