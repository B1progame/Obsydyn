<script lang="ts">
  import { onMount } from "svelte";
  import { net, bytes, callFigures, type CallFigures } from "./net";
  import { app } from "./state.svelte";
  import { t } from "./i18n.svelte";

  let { compact = false }: { compact?: boolean } = $props();
  let call = $state<CallFigures | null>(null);
  let history = $state<number[]>([]);
  let seen = $state({ up: net.up, down: net.down, ping: net.ping });
  onMount(() => {
    const tick = async () => {
      call = await callFigures().catch(() => null);
      seen = { up: net.up, down: net.down, ping: net.ping };
      if (net.ping !== null) history = [...history, net.ping].slice(-30);
    };
    tick();
    const iv = setInterval(tick, 2000);
    return () => clearInterval(iv);
  });
  const status = $derived(app.demo ? "conn.demo" : app.connected ? "conn.online" : "conn.offline");
  const top = $derived(Math.max(20, ...history));
  const line = $derived(history.map((v, i) => `${(i / 29) * 100},${30 - (v / top) * 26}`).join(" "));
  const ms = (v: number | null) => (v === null ? "–" : `${v} ms`);
</script>

{#if compact}
  <a class="hud glass" href="#/settings/calls" aria-label={t("conn.title")}>
    <span class="led" class:on={app.connected && !app.demo} aria-hidden="true"></span>
    <b>{ms(seen.ping)}</b>
    <span>{bytes(seen.up + seen.down + (call?.media ?? 0))}</span>
    {#if call}<span>{call.down + call.up} kbit/s</span>{/if}
  </a>
{:else}
  <dl class="stats">
    <div><dt>{t("conn.state")}</dt><dd>{t(status)}</dd></div>
    <div><dt>{t("conn.ping")}</dt><dd>{ms(seen.ping)}</dd></div>
    <div><dt>{t("conn.up")}</dt><dd>{bytes(seen.up)}</dd></div>
    <div><dt>{t("conn.down")}</dt><dd>{bytes(seen.down)}</dd></div>
  </dl>
  {#if history.length > 1}<svg class="pingline" viewBox="0 0 100 32" preserveAspectRatio="none" role="img" aria-label={t("conn.ping")}><polyline points={line} /></svg>{/if}
  {#if call}
    <h3>{t("conn.call")}</h3>
    <dl class="stats">
      <div><dt>RTT</dt><dd>{ms(call.rtt)}</dd></div>
      <div><dt>{t("conn.up")}</dt><dd>{call.up} kbit/s</dd></div>
      <div><dt>{t("conn.down")}</dt><dd>{call.down} kbit/s</dd></div>
      <div><dt>{t("conn.loss")}</dt><dd>{call.loss === null ? "–" : call.loss + " %"}</dd></div>
      <div><dt>{t("conn.res")}</dt><dd>{call.resolution || "–"}</dd></div>
      <div><dt>Codec</dt><dd>{call.codec || "–"}</dd></div>
      <div><dt>{t("conn.media")}</dt><dd>{bytes(call.media)}</dd></div>
    </dl>
  {/if}
  <p class="hint">{t(app.demo ? "conn.demoNote" : "conn.note")}</p>
{/if}
