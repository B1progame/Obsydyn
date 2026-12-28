<!-- A game somebody named, matched against my own PC. Play asks once and then asks my own PC to start my own
     copy; the PC checks its own rules again. Nothing here runs without a tap. -->
<script lang="ts">
  import { onMount } from "svelte";
  import { extras, startOnPc } from "../extras.svelte";
  import { t } from "../i18n.svelte";
  import { toast } from "../ui.svelte";
  import Sheet from "../Sheet.svelte";
  import PlayCard from "./PlayCard.svelte";
  import GameTile from "./GameTile.svelte";
  import { ensurePcs } from "./mygames.svelte";
  import { findOn } from "./matchgame";
  import type { PlayGame } from "../media/payload";

  let { game }: { game: PlayGame } = $props();
  let asking = $state(false);
  let busy = $state(false);
  const found = $derived(findOn(extras.pcs, game));
  const running = $derived(!!found && found.pc.online && found.pc.data.running === found.game.title);
  const line = $derived(running ? t("play.now") : found ? t("play.here") : !extras.pcsLoaded ? "" : extras.pcs.length ? t("play.notHere") : t("play.noPc"));
  onMount(ensurePcs);

  function play() {
    if (!found) return void toast(t(extras.pcs.length ? "play.notHere" : "play.noPc"));
    if (!found.pc.online) return void toast(t("pc.result.pc_offline"));
    asking = true;
  }
  async function start() {
    const target = found;
    asking = false;
    if (!target || busy) return;
    busy = true;
    const status = await startOnPc(target.pc, target.game.id);
    busy = false;
    const key = "pc.result." + status;
    toast(t(t(key) === key ? "pc.result.error" : key, { name: target.game.title }));
  }
</script>

{#snippet picture()}<GameTile name={game.n} id={found?.game.id} sent={game.p} />{/snippet}

<PlayCard {picture} name={game.n} {line} onplay={play} {busy} />

{#if asking && found}
  <Sheet title={t("play.ask", { name: found.pc.data.name })} onclose={() => (asking = false)}>
    <p class="what">{found.game.title}</p>
    <div class="row">
      <button type="button" class="btn" onclick={() => (asking = false)}>{t("common.cancel")}</button>
      <button type="button" class="btn primary confirm-start" onclick={start}>{t("play.start")}</button>
    </div>
  </Sheet>
{/if}

<style>
  .what { margin: 0 0 16px; font-weight: 600; overflow-wrap: anywhere; }
  .row { display: flex; gap: 10px; justify-content: flex-end; flex-wrap: wrap; }
</style>
