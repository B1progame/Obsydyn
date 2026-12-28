<script lang="ts">
  import { fade } from "svelte/transition";
  import VoiceButton from "../lib/voice/VoiceButton.svelte";
  import { voice } from "../lib/voice/voice.svelte";
  import { call, acceptCall, declineCall, hangup, renewCallMic, toggleMute, toggleCamera, flipCamera, toggleShare } from "../lib/call.svelte";
  import MicAgain from "../lib/MicAgain.svelte";
  import { iosApp } from "../lib/platform";
  import { app, friendOf } from "../lib/state.svelte";
  import { t } from "../lib/i18n.svelte";
  import { calm } from "../lib/ui.svelte";
  import Avatar from "../lib/Avatar.svelte";
  import Icon from "../lib/Icon.svelte";
  import Video from "../lib/Video.svelte";
  import Sound from "../lib/Sound.svelte";
  import { canShare } from "../lib/rtc";


  const name = $derived(friendOf(call.peerId)?.displayName ?? "");
  const pictures = $derived(call.remote.filter((s) => s.getVideoTracks().length));
  // the newest picture, but a shared screen before their camera
  const main = $derived([...pictures].reverse().find((s) => s.id !== call.peerCam) ?? pictures.at(-1));
  const phone = matchMedia("(pointer: coarse)").matches;
  const status = $derived(
    call.phase === "in" ? t(call.video ? "call.incomingVideo" : "call.incoming", { name })
    : call.phase === "out" ? t(call.ringing ? "call.ringing" : "call.calling", { name })
    : call.phase === "connecting" ? t("call.connecting")
    : call.unstable ? t("call.reconnecting")
    : `${String(Math.floor(call.seconds / 60)).padStart(2, "0")}:${String(call.seconds % 60).padStart(2, "0")}`);

  // minimised: the dialog is closed, not removed, so the sound goes on
  function modal(node: HTMLDialogElement, mini: boolean) {
    if (!mini) node.showModal();
    return { update(next: boolean) { if (next && node.open) node.close(); else if (!next && !node.open) node.showModal(); }, destroy: () => node.close() };
  }
</script>

<dialog use:modal={call.mini} class="call" aria-label={name} oncancel={(e) => e.preventDefault()} transition:fade={{ duration: calm() ? 0 : 220 }}>
  <div class="call-stage">
    {#if main}<Video stream={main} muted label={name} shared={pictures.length > 1} />
    {:else}
      <div class="call-who" class:ringing={call.phase === "in" || call.phase === "out"}>
        <!-- two crystal outlines breathe outwards while it rings and lock in place once answered -->
        <svg class="facet-ring" viewBox="0 0 100 100" aria-hidden="true">{#each [0, 1] as i}<polygon points="28,14 72,14 96,38 50,98 4,38" style="--i:{i}" />{/each}</svg>
        <Avatar {name} id={call.peerId} size={132} />
      </div>
    {/if}
  </div>
  {#each call.remote as s (s.id)}<Sound stream={s} muted={app.demo} />{/each}
  <header class="call-head">
    <h2>{name}</h2>
    <p role="status">{status}</p>
    {#if call.selfPaused}<p class="banner" role="alert"><Icon name="micoff" />{t(call.selfPaused === "locked" ? "phone.locked" : "phone.paused")}</p>{/if}
    {#if call.micStuck}<MicAgain onclick={renewCallMic} />{/if}
    {#if call.peerPaused}<p class="banner" role="alert"><Icon name="micoff" />{t(call.peerPaused === "locked" ? "phone.peerLocked" : "phone.peerPaused", { name })}</p>
    {:else if call.peerAway}<p class="call-route">{t("phone.peerAway", { name })}</p>{/if}
    {#if voice.live}<p class="call-route voice-mark"><Icon name="voice" />{t("voice.mark")}</p>{/if}
    {#if call.peerVoice}<p class="call-route voice-mark"><Icon name="voice" />{t("voice.peer", { name })}</p>{/if}
    {#if call.peerMuted}<p class="call-route"><Icon name="micoff" />{t("call.peerMuted", { name })}</p>{/if}
    {#if call.route}<p class="call-route"><Icon name="lock" />{t(call.route === "relay" ? "call.relay" : "call.direct")}</p>{/if}
    {#if call.sharing}<p class="banner"><Icon name="screen" />{t("call.youShare")}</p>
    {:else if pictures.length > 1}<p class="banner"><Icon name="screen" />{t("call.theyShare", { name })}</p>{/if}
    {#if iosApp()}<p class="call-route call-safari">{t("safari.callHint")}</p>{/if}
  </header>
  {#if call.local?.getVideoTracks().length}
    <div class="call-self">
      <Video stream={call.local} muted mirror={!call.sharing && !app.demo && call.facing === "user"} label={t("call.you")} />
      {#if phone && call.camera && !call.sharing}<button class="seat-flip" onclick={flipCamera} aria-label={t("party.flip")}><Icon name="flip" /></button>{/if}
    </div>
  {/if}
  <div class="controls" role="toolbar" aria-label={name}>
    {#if call.phase === "in"}
      <button class="ctl go" onclick={acceptCall}><Icon name="phone" /><span>{t("call.accept")}</span></button>
      <button class="ctl end" onclick={declineCall}><Icon name="hangup" /><span>{t("call.decline")}</span></button>
    {:else}
      {#if call.phase === "active"}
        <button class="ctl" aria-pressed={call.muted} onclick={toggleMute}><Icon name={call.muted ? "micoff" : "mic"} /><span>{t(call.muted ? "call.unmute" : "call.mute")}</span></button>
        <button class="ctl" aria-pressed={call.camera} onclick={toggleCamera}><Icon name={call.camera ? "cam" : "camoff"} /><span>{t(call.camera ? "call.cameraOff" : "call.camera")}</span></button>
        {#if canShare()}<button class="ctl" aria-pressed={call.sharing} title={t("call.shareHint")} onclick={toggleShare}><Icon name="screen" /><span>{t(call.sharing ? "call.stopShare" : "call.share")}</span></button>{/if}
      {/if}
      {#if !call.mini}<VoiceButton />{/if}
      <button class="ctl" onclick={() => (call.mini = true)}><Icon name="chat" /><span>{t("call.minimise")}</span></button>
      <button class="ctl end" onclick={hangup}><Icon name="hangup" /><span>{t("call.hangup")}</span></button>
    {/if}
  </div>
</dialog>
