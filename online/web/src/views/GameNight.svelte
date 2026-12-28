<script lang="ts">
  import MiniPic from "../lib/pics/MiniPic.svelte";
  import { segDrag } from "../lib/segdrag";
  import { onMount } from "svelte";
  import { planning, loadPlans, savePlan, answerPlan, cancelPlan, type Plan } from "../lib/plans.svelte";
  import { GAMES, type Answer } from "../lib/plans";
  import { app, nameOf } from "../lib/state.svelte";
  import { t, i18n, errText } from "../lib/i18n.svelte";
  import { toast } from "../lib/ui.svelte";
  import Icon from "../lib/Icon.svelte";
  import Sheet from "../lib/Sheet.svelte";

  /** a friend's id or a group's id */
  let { conv }: { conv: string } = $props();

  let editing = $state<{ id?: string } | null>(null);
  let title = $state(""), when = $state(""), note = $state("");
  let games = $state<string[]>([]);
  let busy = $state(false), error = $state(""), sure = $state("");

  const plans = $derived(planning.plans.filter((p) => p.conv === conv));
  const answers: Answer[] = ["yes", "maybe", "no"];
  const date = (ms: number) => new Date(ms).toLocaleString(i18n.lang, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  /** what a datetime-local field wants: local time without a zone */
  const field = (ms: number) => new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

  onMount(() => { loadPlans().catch(() => {}); });

  function open(plan?: Plan) {
    editing = { id: plan?.id };
    title = plan?.text?.title ?? "";
    note = plan?.text?.note ?? "";
    games = Array.from({ length: GAMES }, (_, i) => plan?.text?.games[i] ?? "");
    when = field(plan?.at ?? new Date(Date.now() + 86400_000).setHours(19, 0, 0, 0));
    error = "";
  }
  async function run(work: () => Promise<void>) {
    if (busy) return;
    busy = true;
    try { await work(); } catch (e: any) { toast(errText(e?.code ?? "")); }
    busy = false;
  }
  async function submit(e: Event) {
    e.preventDefault();
    const at = new Date(when).getTime();
    if (!(at > Date.now() + 60_000 && at < Date.now() + 90 * 86400_000)) { error = t("plan.badTime"); return; }
    await run(async () => { await savePlan(conv, { title, games, note }, at, editing?.id); editing = null; });
  }
  function cancel(id: string) {
    if (sure !== id) { sure = id; return; }
    run(() => cancelPlan(id));
  }
</script>

<section class="nights" aria-label={t("plan.title")}>
  {#each plans as p (p.id)}
    <article class="panel night">
      <header>
        <Icon name="clock" />
        <span class="meta"><b>{p.text?.title || t("plan.title")}</b><span><time datetime={new Date(p.at).toISOString()}>{date(p.at)}</time> · {p.owner === app.user!.id ? t("plan.mine") : t("plan.by", { name: nameOf(p.owner) })}</span></span>
      </header>
      {#if p.text}
        {#if p.text.games.length}<ul class="games">{#each p.text.games as g}<li><MiniPic name={g} />{g}</li>{/each}</ul>{/if}
        {#if p.text.note}<p class="note">{p.text.note}</p>{/if}
      {:else}<p class="quiet">{t("plan.elsewhere")}</p>{/if}
      {#if Object.keys(p.answers).length}
        <ul class="who-answered">{#each Object.entries(p.answers) as [user, a] (user)}<li><span>{nameOf(user)}</span><b>{t("plan." + a)}</b></li>{/each}</ul>
      {/if}
      <div class="row">
        <div class="seg" use:segDrag role="group" aria-label={t("plan.answerFor")}>
          {#each answers as a}<button type="button" class:on={p.answers[app.user!.id] === a} aria-pressed={p.answers[app.user!.id] === a} disabled={busy} onclick={() => run(() => answerPlan(p, a))}>{t("plan." + a)}</button>{/each}
        </div>
        {#if p.owner === app.user!.id}
          <div class="pair">
            {#if p.text}<button type="button" class="btn small" disabled={busy} onclick={() => open(p)}>{t("plan.change")}</button>{/if}
            <button type="button" class="btn small danger" disabled={busy} onclick={() => cancel(p.id)} onblur={() => (sure = "")}>{sure === p.id ? t("plan.cancelSure") : t("plan.cancel")}</button>
          </div>
        {/if}
      </div>
    </article>
  {/each}
  <button type="button" class="btn small" onclick={() => open()}><Icon name="plus" />{t("plan.new")}</button>
</section>

{#if editing}
  <Sheet title={t(editing.id ? "plan.edit" : "plan.new")} onclose={() => (editing = null)}>
    <form class="plan-form" onsubmit={submit}>
      <label class="field"><span class="label">{t("plan.when")}</span><input class="input" type="datetime-local" bind:value={when} required /></label>
      <label class="field"><span class="label">{t("plan.name")}</span><input class="input" bind:value={title} maxlength="60" placeholder={t("plan.namePlaceholder")} /></label>
      {#each games as _, i}
        <label class="field"><span class="label">{t("plan.game", { n: i + 1 })}</span><input class="input" bind:value={games[i]} maxlength="60" /></label>
      {/each}
      <label class="field"><span class="label">{t("plan.note")}</span><input class="input" bind:value={note} maxlength="200" /></label>
      <p class="hint">{t(editing.id ? "plan.moved" : "plan.hint")}</p>
      {#if error}<p class="err" role="alert">{error}</p>{/if}
      <button class="btn primary" disabled={busy}>{t(editing.id ? "plan.save" : "plan.send")}</button>
    </form>
  </Sheet>
{/if}

<style>
  .nights { display: flex; flex-direction: column; gap: 10px; align-items: stretch; min-width: 0; }
  .nights > .btn { align-self: flex-start; }
  .night { padding: 16px; gap: 10px; }
  header { display: flex; align-items: center; gap: 12px; min-width: 0; }
  ul { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
  .games li :global(img) { vertical-align: middle; width: 18px; height: 24px; margin: -3px 8px -3px -4px; }
  .games li { padding: 6px 12px; border-radius: var(--r-full); background: var(--panel-2); font-size: 0.9rem; overflow-wrap: anywhere; }
  .note { margin: 0; overflow-wrap: anywhere; }
  .who-answered { gap: 4px 14px; font-size: 0.86rem; color: var(--dim); }
  .who-answered b { margin-left: 5px; color: var(--muted); font-weight: 560; }
  .row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; justify-content: space-between; }
  .plan-form { display: flex; flex-direction: column; gap: 12px; }
</style>
