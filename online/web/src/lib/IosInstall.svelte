<script lang="ts">
  import { t } from "./i18n.svelte";
  import Icon from "./Icon.svelte";
  let { dismissible = false }: { dismissible?: boolean } = $props();
  let gone = $state(localStorage.getItem("ios-card") === "1");
  const close = () => { localStorage.setItem("ios-card", "1"); gone = true; };
  const steps = [["share", "ios.step1"], ["add", "ios.step2"], ["bell", "ios.step3"]] as const;
</script>

{#if !(dismissible && gone)}
  <section class="panel ios-install" aria-label={t("ios.title")}>
    <h2>{t("ios.title")}</h2>
    <ol>{#each steps as [icon, key]}<li><span class="row-ic"><Icon name={icon} /></span><span>{t(key)}</span></li>{/each}</ol>
    <p class="quiet">{t("ios.again")}</p>
    <p class="quiet">{t("hist.iconGone")}</p>
    {#if dismissible}<button class="btn small" onclick={close}>{t("ios.later")}</button>{/if}
  </section>
{/if}
