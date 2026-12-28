<script lang="ts">
  // The course of a dare: one tap opens the same course right here.
  import { goHash } from "../route.svelte";
  import { t } from "../i18n.svelte";
  import { darePath, type Dare } from "./dare";
  import { gameName } from "./challenge";
  import PlayCard from "./PlayCard.svelte";
  let { dare, onremove }: { dare: Dare; onremove?: () => void } = $props();
  const go = (e: Event) => { e.preventDefault(); goHash(darePath(dare)); };
</script>

{#snippet picture()}<img class="art" src={`/games/${dare.game}.webp`} alt="" width="52" height="52" />{/snippet}

<PlayCard {picture} name={gameName(dare.game)} line={t(dare.seed ? "dare.same" : "dare.open")} href={darePath(dare)} onplay={go} {onremove} removeLabel={t("dare.remove")} />
