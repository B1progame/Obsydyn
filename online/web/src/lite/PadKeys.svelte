<script lang="ts">
  // A small keyboard for the controller.
  import { t } from "../lib/i18n.svelte";
  let { target, onclose }: { target: HTMLInputElement | HTMLTextAreaElement; onclose: () => void } = $props();
  const rows = ["1234567890", "qwertzuiopü", "asdfghjklöä", "yxcvbnm,.-@?"];
  let shift = $state(false);
  let value = $state("");
  $effect(() => { value = target.value; });
  function set(v: string) { target.value = v; value = v; target.dispatchEvent(new Event("input", { bubbles: true })); }
  function enter() {
    onclose();
    target.focus();
    if (target.form) target.form.requestSubmit();
    else target.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  }
</script>

<div class="padkeys" data-keys role="dialog" aria-modal="true" aria-label={t("desk.keyboard")}>
  <p class="typed">{target.type === "password" ? "•".repeat(value.length) : value}<i></i></p>
  {#each rows as row, n (row)}
    <div>{#each row as c (c)}<button {@attach (el) => { if (n === 1 && c === "q") el.focus(); }} onclick={() => set(value + (shift ? c.toUpperCase() : c))}>{shift ? c.toUpperCase() : c}</button>{/each}</div>
  {/each}
  <div>
    <button class="wide" class:on={shift} aria-pressed={shift} onclick={() => (shift = !shift)}>{t("desk.shift")}</button>
    <button class="space" onclick={() => set(value + " ")}>{t("desk.space")}</button>
    <button class="wide" onclick={() => set(value.slice(0, -1))}>{t("desk.delete")}</button>
    <button class="wide" onclick={onclose}>{t("desk.done")}</button>
    <button class="wide go" onclick={enter}>{t("desk.enter")}</button>
  </div>
</div>

<style>
  .padkeys { position: fixed; left: 50%; bottom: 58px; transform: translateX(-50%); z-index: 90; width: min(760px, 100% - 24px); display: grid; gap: 6px; padding: 14px; border-radius: 22px; background: rgb(14 16 26 / 94%); border: 1px solid var(--line, rgb(255 255 255 / 14%)); box-shadow: 0 30px 80px rgb(0 0 0 / 60%); }
  .typed { margin: 0 4px 4px; min-height: 1.5em; overflow: hidden; white-space: nowrap; direction: rtl; text-align: left; }
  .typed i { display: inline-block; width: 1px; height: 1em; background: currentColor; vertical-align: middle; }
  div div { display: flex; gap: 6px; }
  button { flex: 1; min-width: 0; min-height: 40px; border-radius: 11px; border: 1px solid transparent; background: rgb(255 255 255 / 8%); color: inherit; font: inherit; }
  .wide { flex: 2; }
  .space { flex: 4; }
  .on, .go { background: var(--accent); color: var(--accent-ink, #0b1020); }
</style>
