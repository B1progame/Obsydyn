<script lang="ts">
  // What the microphone did on this device: to look at, copy and pass on.
  import { t } from "./i18n.svelte";
  import { toast } from "./ui.svelte";
  import { asText, clearLog, clock, lines, type Line } from "./miclog";

  let shown = $state<Line[]>([]);
  const read = () => (shown = [...lines()].reverse());
  const copy = () => navigator.clipboard.writeText(asText()).then(() => toast(t("miclog.copied"))).catch(() => toast(t("err.generic")));
</script>

<details class="miclog" ontoggle={read}>
  <summary>{t("miclog.title")}</summary>
  <p class="hint">{t("miclog.help")}</p>
  <div class="pair">
    <button class="btn small" onclick={copy}><span>{t("miclog.copy")}</span></button>
    <button class="btn small" onclick={() => { clearLog(); read(); }}>{t("miclog.clear")}</button>
  </div>
  <ol>{#each shown as l}<li><time>{clock(l.at)}</time> {l.what}</li>{:else}<li>{t("miclog.empty")}</li>{/each}</ol>
  <a class="btn small test" href="/mic-test.html">{t("miclog.test")}</a>
</details>

<style>
  .miclog summary { cursor: pointer; min-height: 44px; display: flex; align-items: center; font-weight: 600; font-size: 0.92rem; }
  ol { list-style: none; margin: 10px 0 0; padding: 10px 12px; max-height: 260px; overflow: auto; border-radius: 14px; background: var(--well); font: 0.76rem/1.6 var(--mono); user-select: text; -webkit-user-select: text; }
  li { overflow-wrap: anywhere; }
  time { color: var(--dim); }
  .test { margin-top: 10px; }
</style>
