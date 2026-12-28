<script lang="ts">
  import { onMount } from "svelte";
  import { planning, openQuests, setQuests, setTask, myTask, library, inviteQuest, joinQuest, leaveQuest, type Circle } from "../lib/plans.svelte";
  import { app } from "../lib/state.svelte";
  import { t, errText } from "../lib/i18n.svelte";
  import { toast } from "../lib/ui.svelte";
  import Icon from "../lib/Icon.svelte";
  import Avatar from "../lib/Avatar.svelte";
  import Sheet from "../lib/Sheet.svelte";

  let busy = $state(false), inviting = $state(false);
  let chosen = $state<string[]>([]);
  const task = $derived(planning.task.week ? myTask() : null);
  const own = $derived(planning.circles.find((c) => c.owner === app.user?.id));
  const free = $derived(app.friends.filter((f) => !f.blocked && !own?.people.some((p) => p.id === f.id)));
  const ownerName = (c: Circle) => c.people.find((p) => p.id === c.owner)?.name ?? "";
  const together = (c: Circle) => {
    const all = c.people.filter((p) => p.joined);
    return t("quest.together", { done: all.filter((p) => p.share?.done).length, all: all.length });
  };

  async function run(work: () => Promise<unknown>) {
    if (busy) return;
    busy = true;
    try { await work(); } catch (e: any) { toast(errText(e?.code ?? "")); }
    busy = false;
  }
  onMount(() => { if (planning.questsOn) run(openQuests); });
</script>

<a class="btn small back self-start" href="#/games"><Icon name="back" />{t("nav.games")}</a>
<h1 class="page-title">{t("quest.title")}</h1>

{#if !planning.questsOn}
  <section class="panel">
    <p>{t("quest.intro")}</p>
    <button type="button" class="btn primary" disabled={busy} onclick={() => run(() => setQuests(true))}>{t("quest.on")}</button>
  </section>
{:else}
  <div class="columns">
    <div class="col">
      {#if task}
        <section class="panel" aria-label={t("quest.week")}>
          <p class="label">{t("quest.week")}</p>
          <h2>{t("quest.kind." + task.kind)}</h2>
          {#if task.game}<p class="game">{task.game.title}</p>{/if}
          {#if !library().length}<p class="hint">{t("quest.noLibrary")}</p>{/if}
          <div class="pair">
            <button type="button" class="btn small" class:primary={!planning.task.done} aria-pressed={planning.task.done} disabled={busy} onclick={() => run(() => setTask({ done: !planning.task.done }))}>
              <Icon name="check" />{t(planning.task.done ? "quest.undo" : "quest.done")}
            </button>
            {#if !planning.task.done}<button type="button" class="btn small" disabled={busy} onclick={() => run(() => setTask({ skip: planning.task.skip + 1 }))}>{t("quest.another")}</button>{/if}
          </div>
        </section>
      {/if}
      <section class="panel">
        <button type="button" class="btn small" disabled={!free.length} onclick={() => { chosen = []; inviting = true; }}><Icon name="plus" />{t("quest.invite")}</button>
        <button type="button" class="btn small" disabled={busy} onclick={() => run(() => setQuests(false))}>{t("quest.off")}</button>
        <p class="hint">{t("quest.offHint")}</p>
      </section>
    </div>

    <div class="col">
      {#each planning.circles as c (c.id)}
        <section class="panel">
          {#if c.joined}
            <h2>{t("quest.circleOf", { name: ownerName(c) })}</h2>
            <p class="quiet" role="status">{together(c)}</p>
            {#each c.people as p (p.id)}
              <div class="row-item compact">
                <Avatar name={p.name} id={p.id} size={32} />
                <span class="meta"><b>{p.name}</b><span>{!p.joined ? t("quest.pending") : p.share ? t("quest.kind." + p.share.kind) : t("quest.open")}</span></span>
                {#if p.share?.done}<span class="done" role="img" aria-label={t("quest.done")}><Icon name="check" /></span>{/if}
              </div>
            {/each}
            <button type="button" class="btn small" disabled={busy} onclick={() => run(() => leaveQuest(c.id))}>{t(c.owner === app.user?.id ? "quest.close" : "quest.leave")}</button>
          {:else}
            <p>{t("quest.invitedBy", { name: ownerName(c) })}</p>
            <div class="pair">
              <button type="button" class="btn small primary" disabled={busy} onclick={() => run(() => joinQuest(c.id))}>{t("quest.join")}</button>
              <button type="button" class="btn small" disabled={busy} onclick={() => run(() => leaveQuest(c.id))}>{t("quest.decline")}</button>
            </div>
          {/if}
        </section>
      {/each}
    </div>
  </div>
{/if}

{#if inviting}
  <Sheet title={t("quest.invite")} onclose={() => (inviting = false)}>
    <div class="choose">
      {#each free as f (f.id)}
        <button type="button" class="chip-person" aria-pressed={chosen.includes(f.id)} onclick={() => (chosen = chosen.includes(f.id) ? chosen.filter((x) => x !== f.id) : [...chosen, f.id])}>
          <Avatar name={f.displayName} id={f.id} size={28} />{f.displayName}
        </button>
      {/each}
    </div>
    <button type="button" class="btn primary" disabled={busy || !chosen.length} onclick={() => run(async () => { await inviteQuest(chosen); inviting = false; })}>{t("quest.send")}</button>
  </Sheet>
{/if}

<style>
  .game { margin: 0; font-size: 1.15rem; color: var(--muted); overflow-wrap: anywhere; }
  .done { color: var(--accent); display: inline-flex; }
  .choose { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; }
</style>
