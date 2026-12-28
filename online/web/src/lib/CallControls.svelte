<script lang="ts">
  // Lives as long as a call or a party: the lock screen and the control centre show who it is with and
  // offer to mute or hang up, as far as the phone's browser takes part (each action is tried on its own).
  import { call, hangup, toggleMute } from "./call.svelte";
  import { party, leaveParty, toggleMute as toggleParty } from "./party.svelte";
  import { friendOf } from "./state.svelte";
  import { t } from "./i18n.svelte";
  import { audioSession } from "./phone";

  const inCall = $derived(call.phase !== "idle");
  const name = $derived(inCall ? (friendOf(call.peerId)?.displayName ?? "Obsydyn") : t("nav.party"));
  const muted = $derived(inCall ? call.muted : party.muted);

  function action(kind: string, run: (() => void) | null) {
    try { navigator.mediaSession?.setActionHandler(kind as MediaSessionAction, run); } catch { /* this browser lacks it */ }
  }

  $effect(() => {
    // one that only rings has no call to control yet
    if (call.phase === "in" || !navigator.mediaSession || typeof MediaMetadata === "undefined") return;
    navigator.mediaSession.metadata = new MediaMetadata({ title: name, artist: "Obsydyn Online", artwork: [{ src: "/icon-512.png", sizes: "512x512", type: "image/png" }] });
    navigator.mediaSession.playbackState = "playing";
    action("togglemicrophone", () => (call.phase !== "idle" ? toggleMute() : toggleParty()));
    action("hangup", () => (call.phase !== "idle" ? hangup() : leaveParty()));
  });
  $effect(() => {
    try { (navigator.mediaSession as { setMicrophoneActive?: (on: boolean) => void })?.setMicrophoneActive?.(!muted); } catch { /* not allowed now */ }
  });
  // gone with the last call or party: the phone goes back to ordinary sound
  $effect(() => () => {
    action("togglemicrophone", null);
    action("hangup", null);
    if (navigator.mediaSession) { navigator.mediaSession.metadata = null; navigator.mediaSession.playbackState = "none"; }
    audioSession(false);
  });
</script>
