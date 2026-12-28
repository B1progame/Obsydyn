<script lang="ts">
  // While a party or a minimised call runs: who it is, what my microphone and camera are doing, and the way back.
  import { app, friendOf } from "./state.svelte";
  import { party, room, toggleMute as partyMute, toggleCamera as partyCamera, leaveParty, renewPartyMic } from "./party.svelte";
  import MicAgain from "./MicAgain.svelte";
  import { voice } from "./voice/voice.svelte";
  import { call, hangup, renewCallMic, toggleMute as callMute, toggleCamera as callCamera } from "./call.svelte";
  import { speaking, listen } from "./speaking.svelte";
  import { t } from "./i18n.svelte";
  import Gem from "./Gem.svelte";
  import Icon from "./Icon.svelte";

  // a minimised call comes first: it is what somebody is talking in
  const inCall = $derived(call.mini && call.phase !== "idle");
  const name = $derived(friendOf(call.peerId)?.displayName ?? "");
  const joined = $derived(room()?.members.filter((m) => m.joined).length ?? 1);
  const stream = $derived(inCall ? call.local : party.local);
  const camOn = $derived(inCall ? call.camera : party.camera);
  // a call can switch its camera on once it is connected
  const video = $derived(inCall ? call.phase === "active" : true);
  const muted = $derived(inCall ? call.muted : party.muted);
  const micOff = $derived(muted || (!stream && !app.demo));
  const sharing = $derived(inCall ? call.sharing : party.sharing);
  const talking = $derived(inCall ? !!speaking.call : Object.entries(speaking).some(([k, on]) => on && k !== "call"));
  const clock = $derived(`${String(Math.floor(call.seconds / 60)).padStart(2, "0")}:${String(call.seconds % 60).padStart(2, "0")}`);
  $effect(() => { if (inCall && call.remote[0]) return listen("call", call.remote[0]); });
</script>

<aside class="live-bar" aria-label={t(inCall ? "call.title" : "party.title")}>
  {#if inCall ? call.micStuck : party.micStuck}<div class="live-again"><MicAgain onclick={inCall ? renewCallMic : renewPartyMic} /></div>{/if}
  <div class="live-glass">
    {#snippet body()}
      <span class="live-gem" class:talking={talking}><Gem size={34} live wave={talking} /></span>
      <span class="live-text">
        <b>{inCall ? `${name} · ${call.phase === "active" ? clock : t("call.connecting")}` : `${t("party.title")} · ${joined}`}</b>
        <span>{t(micOff ? "live.micOff" : camOn ? "live.camOn" : "live.micOn")}{sharing ? " · " + t("live.share") : ""}{voice.live ? " · " + t("voice.mark") : ""}{inCall && call.peerVoice ? " · " + t("voice.peer", { name }) : ""}</span>
      </span>
    {/snippet}
    {#if inCall}<button class="live-back" onclick={() => (call.mini = false)} aria-label={t("call.back")}>{@render body()}</button>
    {:else}<a class="live-back" href="#/party" aria-label={t("live.back")}>{@render body()}</a>{/if}
    <button class="live-btn" class:off={micOff} aria-pressed={muted} disabled={!stream && !app.demo} onclick={() => (inCall ? callMute() : partyMute())} aria-label={t(muted ? "call.unmute" : "call.mute")}><Icon name={micOff ? "micoff" : "mic"} /></button>
    {#if video}<button class="live-btn" class:off={!camOn} aria-pressed={!camOn} onclick={() => (inCall ? callCamera() : partyCamera())} aria-label={t(camOn ? "call.cameraOff" : "call.camera")}><Icon name={camOn ? "cam" : "camoff"} /></button>{/if}
    <button class="live-btn end" onclick={() => (inCall ? hangup() : leaveParty())} aria-label={t(inCall ? "call.hangup" : "party.leave")}><Icon name="hangup" /></button>
  </div>
</aside>

<style>
  .live-again { display: grid; justify-items: center; margin-bottom: 8px; }
</style>
