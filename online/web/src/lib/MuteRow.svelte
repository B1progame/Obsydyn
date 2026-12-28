<script lang="ts">
  import { segDrag } from "./segdrag";
  import { extras, isMuted, setMute } from "./extras.svelte";
  import { t, clock } from "./i18n.svelte";
  import { toast } from "./ui.svelte";

  let { conv }: { conv: string } = $props();
  const muted = $derived(isMuted(conv));
  const set = (h: 0 | 1 | 8 | null) => setMute(conv, h).catch(() => toast(t("err.generic")));
</script>

<div class="mute-row">
  <p class="label">{muted ? (extras.mutes[conv] ? t("mute.until", { time: clock(extras.mutes[conv]) }) : t("mute.on")) : t("mute.title")}</p>
  {#if muted}<button class="btn" onclick={() => set(null)}>{t("mute.off")}</button>
  {:else}
    <div class="seg" use:segDrag role="group" aria-label={t("mute.title")}>
      <button onclick={() => set(1)}>{t("mute.h1")}</button><button onclick={() => set(8)}>{t("mute.h8")}</button><button onclick={() => set(0)}>{t("mute.forever")}</button>
    </div>
  {/if}
</div>
