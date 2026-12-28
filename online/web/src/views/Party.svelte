<script lang="ts">
  import { app } from "../lib/state.svelte";
  import VoiceButton from "../lib/voice/VoiceButton.svelte";
  import { voice } from "../lib/voice/voice.svelte";
  import { party, room, createParty, joinParty, leaveParty, declineParty, inviteMore, toggleMute, toggleCamera, flipCamera, toggleShare, renewPartyMic } from "../lib/party.svelte";
  import MicAgain from "../lib/MicAgain.svelte";
  import SafariMove from "../lib/SafariMove.svelte";
  import { route } from "../lib/route.svelte";
  import { speaking } from "../lib/speaking.svelte";
  import { ApiError } from "../lib/api";
  import { t, errText } from "../lib/i18n.svelte";
  import { toast } from "../lib/ui.svelte";
  import Avatar from "../lib/Avatar.svelte";
  import Icon from "../lib/Icon.svelte";
  import Video from "../lib/Video.svelte";
  import Picker from "../lib/Picker.svelte";
  import Sheet from "../lib/Sheet.svelte";
  import { canShare } from "../lib/rtc";

  let chosen = $state<string[]>([]);
  let picked = $state<string[]>([]);
  let inviting = $state(false);
  const current = $derived(room());
  const joined = $derived(current?.members.filter((m) => m.joined) ?? []);
  const pending = $derived(current?.members.filter((m) => !m.joined) ?? []);
  const others = $derived(party.rooms.filter((r) => r.id !== party.id));
  const invitable = $derived(app.friends.filter((f) => !current?.members.some((m) => m.id === f.id)));
  const hostName = (r: (typeof party.rooms)[number]) => r.members.find((m) => m.id === r.host)?.displayName ?? "?";
  const liveVideo = (s?: MediaStream) => !!s?.getVideoTracks().length;
  // the first stream is the voice with the camera; a camera that is off leaves a black picture behind
  const pictures = (list: MediaStream[], dark: boolean) => list.filter((s, i) => liveVideo(s) && !(dark && i === 0));
  const phone = matchMedia("(pointer: coarse)").matches;

  // the table has five seats: mine, the people in the room or invited, the rest free
  type Seat = { id: string; name: string; here: boolean } | null;
  const me = $derived({ id: app.user!.id, name: app.user!.displayName, here: true });
  const taken = $derived(current
    ? [me, ...joined.filter((m) => m.id !== me.id).map((m) => ({ id: m.id, name: m.displayName, here: true })), ...pending.filter((m) => m.id !== me.id).map((m) => ({ id: m.id, name: m.displayName, here: false }))]
    : [me, ...chosen.flatMap((id) => app.friends.filter((f) => f.id === id).map((f) => ({ id, name: f.displayName, here: false })))]);
  const seats = $derived<Seat[]>([...taken.slice(0, 5), ...Array<Seat>(Math.max(0, 5 - taken.length)).fill(null)]);

  function openSeats() { picked = current ? [] : [...chosen]; inviting = true; }
  async function invite() {
    if (!current) { chosen = picked; inviting = false; return; }
    try { await inviteMore(picked); inviting = false; }
    catch (e) { toast(errText(e instanceof ApiError ? e.code : "generic")); }
  }
</script>

<h1 class="page-title">{t("party.title")}</h1>
<p class="quiet lead-line">{current ? t("party.of", { n: joined.length }) : t("party.sub")}</p>
{#if current && joined.length < 2}<p class="play-wait"><a class="btn small play-link" href="#/games">{t("play.wait")}</a></p>{/if}
{#if party.id && party.micStuck}<MicAgain onclick={renewPartyMic} />{/if}
{#if party.sharing}<p class="banner" role="status"><Icon name="screen" />{t("call.youShare")}</p>{/if}

<!-- an invitation comes first: below the table of free seats it was under the fold on a phone -->
{#if !current && others.length}
  <div class="columns even">
    {#each others as r (r.id)}
      {@const inside = r.members.filter((m) => m.joined)}
      <!-- my own seat on another device moves here: it does not count -->
      {@const full = inside.filter((m) => m.id !== me.id).length >= 5}
      <section class="panel">
        <h2>{t("party.from", { name: hostName(r) })}</h2>
        <div class="stacked">{#each inside as m (m.id)}<Avatar name={m.displayName} id={m.id} size={44} />{/each}<span class="quiet">{t("party.of", { n: inside.length })}</span></div>
        {#if route.id === r.id}<p class="hint" role="status">{t("safari.join")}</p>{/if}
        <div class="pair">
          <button class="btn primary" disabled={party.busy || full} onclick={() => joinParty(r.id, false)}>{t("party.join")}</button>
          <button class="btn" disabled={party.busy || full} onclick={() => joinParty(r.id, true)}>{t("party.joinVideo")}</button>
        </div>
        <button class="link" onclick={() => declineParty(r.id)}>{t("party.ignore")}</button>
      </section>
    {/each}
  </div>
{/if}

<ul class="table" aria-label={t("party.seats")}>
  {#each seats as s, i (s ? s.id : "free" + i)}
    {@const mine = s?.id === me.id}
    {@const streams = !s || !current || !s.here ? [] : mine ? (party.local ? [party.local] : []) : (party.streams[s.id] ?? [])}
    {@const seen = pictures(streams, !mine && !!s && !!party.dark[s.id])}
    {@const shown = seen.at(-1)}
    {@const sharing = mine ? party.sharing : !!shown && shown !== streams[0]}
    <li class="seat" class:free={!s} class:away={s && !s.here} class:talking={s && current && speaking[s.id]} class:sharing>
      {#if !s}
        <button class="seat-in" onclick={openSeats} aria-label={t("party.invite")}><Icon name="plus" /><span class="seat-name">{t("party.free")}</span></button>
      {:else if !s.here && !current}
        <button class="seat-in" onclick={() => (chosen = chosen.filter((x) => x !== s.id))} aria-label={t("party.unseat", { name: s.name })}>
          <Avatar name={s.name} id={s.id} size={56} /><span class="seat-name">{s.name}</span>
        </button>
      {:else}
        <figure class="seat-in">
          {#if shown}
            <Video stream={shown} muted mirror={mine && !party.sharing && !app.demo && party.facing === "user"} shared={sharing} label={s.name} />
          {:else}
            <Avatar name={s.name} id={s.id} size={64} />
          {/if}
          {#if mine && phone && party.camera}<button class="seat-flip" onclick={flipCamera} aria-label={t("party.flip")}><Icon name="flip" /></button>{/if}
          <figcaption class="seat-name">
            {#if mine && current && (party.muted || !party.local)}<Icon name="micoff" />{/if}<span>{mine ? t("call.you") : s.name}</span>
            {#if current && (mine ? voice.live : party.voiced[s.id])}<small class="voice-mark">{t("voice.mark")}</small>{/if}
            {#if current && !s.here}<small>{t("party.invited")}</small>{:else if current && !mine && party.paused[s.id]}<small>{t(party.paused[s.id] === "locked" ? "phone.lockedShort" : "phone.pausedShort")}</small>{:else if current && !mine && party.state[s.id] !== "connected"}<small>{t(party.state[s.id] === "noroute" ? "party.noRouteShort" : party.state[s.id] === "silent" ? "party.silent" : "party.connecting")}</small>{/if}
          </figcaption>
        </figure>
      {/if}
    </li>
  {/each}
</ul>

{#if current}
  {#if party.selfPaused}<p class="banner" role="alert">{t(party.selfPaused === "locked" ? "phone.locked" : "phone.paused")}</p>{/if}
  {#if party.noRoute}<p class="banner" role="alert">{t("call.noRoute")}</p>{/if}
  <div class="controls party-bar" role="toolbar" aria-label={t("party.title")}>
    <button class="ctl" aria-pressed={party.muted} onclick={toggleMute} disabled={!party.local && !app.demo}><Icon name={party.muted ? "micoff" : "mic"} /><span>{t(party.muted ? "call.unmute" : "call.mute")}</span></button>
    <button class="ctl" aria-pressed={party.camera} onclick={toggleCamera}><Icon name={party.camera ? "cam" : "camoff"} /><span>{t(party.camera ? "call.cameraOff" : "call.camera")}</span></button>
    {#if canShare() || app.demo}<button class="ctl" aria-pressed={party.sharing} title={t("call.shareHint")} onclick={toggleShare}><Icon name="screen" /><span>{t(party.sharing ? "call.stopShare" : "call.share")}</span></button>{/if}
    <VoiceButton />
    <button class="ctl" onclick={openSeats}><Icon name="plus" /><span>{t("party.invite")}</span></button>
    <button class="ctl end" onclick={leaveParty}><Icon name="hangup" /><span>{t("party.leave")}</span></button>
  </div>
{:else}
  <div class="table-start">
    <div class="pair">
      <button class="btn primary big" disabled={party.busy || !chosen.length} onclick={() => createParty(chosen, false)}><Icon name="party" />{t("party.start")}</button>
      <button class="btn big" disabled={party.busy || !chosen.length} onclick={() => createParty(chosen, true)}><Icon name="cam" />{t("party.startVideo")}</button>
    </div>
    {#if !chosen.length}<p class="quiet">{t(app.friends.length ? "party.tapSeat" : "party.noFriends")}</p>{/if}
  </div>
{/if}

{#if inviting}
  <Sheet title={t("party.invite")} onclose={() => (inviting = false)}>
    {#if current ? invitable.length : app.friends.length}
      <Picker people={current ? invitable : app.friends} bind:chosen={picked} max={current ? Math.max(0, 5 - taken.length) : 4} />
      <button class="btn primary big" disabled={!picked.length && !!current} onclick={invite}>{t(current ? "party.inviteSend" : "party.take")}</button>
    {:else}<p class="hint">{t(app.friends.length ? "party.allIn" : "party.noFriends")}</p>{/if}
  </Sheet>
{/if}

<SafariMove inParty={!!party.id} />
