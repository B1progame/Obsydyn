<script lang="ts">
  // What a locked account sees: why, until when, and that help, blocking and reporting stay open.
  import { app, logout } from "../lib/state.svelte";
  import { t, clock, dayLabel } from "../lib/i18n.svelte";
  import { manage, loadManage } from "../lib/manage.svelte";
  import Brand from "../lib/Brand.svelte";
  import Icon from "../lib/Icon.svelte";

  const st = $derived(manage.st);
  const until = $derived.by(() => {
    const at = st?.opensAt ?? 0;
    if (!at) return t("lock.byParents");
    const day = new Date(at).toDateString() === new Date().toDateString() ? "" : new Date(at).toDateString() === new Date(Date.now() + 86400_000).toDateString() ? t("lock.tomorrow") : dayLabel(at);
    return t("lock.opens", { time: (day ? day + ", " : "") + clock(at) });
  });
</script>

<main class="locked">
  <Brand />
  <span class="lock-ic" aria-hidden="true">
    <svg viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="10.5" width="15" height="10" rx="3" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" /><path d="M12 14.5v2" /></svg>
  </span>
  <h1>{t("lock.title")}</h1>
  <p class="when" role="status">{until}</p>
  <p class="hint">{st?.by === "bedtime" ? t("lock.bedtime") : t("lock.wait")}</p>
  <div class="acts">
    <button class="btn" onclick={() => (manage.report = "pick")}>{t("report.open")}</button>
    <button class="btn" onclick={() => (manage.info = true)}>{t("info.open")}</button>
  </div>
  <p class="hint">{t("info.help")}</p>
  {#if app.demo}
    <button class="btn small" onclick={() => (manage.preview = false)}>{t("demo.lockEnd")}</button>
  {:else}
    <div class="acts">
      <button class="btn small" onclick={() => loadManage().catch(() => {})}><Icon name="check" />{t("lock.look")}</button>
      <button class="btn small" onclick={() => logout()}>{t("lock.signOut")}</button>
    </div>
  {/if}
</main>

<style>
  .locked { min-height: 100dvh; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; text-align: center; padding: 32px 22px calc(32px + env(safe-area-inset-bottom)); max-width: 440px; margin: 0 auto; }
  .lock-ic { width: 84px; height: 84px; border-radius: 28px; display: grid; place-items: center; background: rgba(255, 255, 255, 0.07); border: 1px solid rgba(255, 255, 255, 0.1); margin-top: 8px; }
  h1 { margin: 0; font-size: 1.6rem; }
  .when { margin: 0; font-size: 1.1rem; font-weight: 600; }
  .acts { display: flex; flex-wrap: wrap; gap: 10px; justify-content: center; }
</style>
