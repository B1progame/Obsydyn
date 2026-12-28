<script lang="ts">
  import { api, ApiError } from "./api";
  import { t, errText } from "./i18n.svelte";
  import { go } from "./route.svelte";
  import BrandMark from "./BrandMark.svelte";
  import * as fire from "./firebase";
  import { inLite, iosApp } from "./platform";
  import CodeSignIn from "./CodeSignIn.svelte";

  let { intent = "login", auto = false, onlinked }: { intent?: "login" | "link"; auto?: boolean; onlinked?: () => void } = $props();

  let providers = $state<{ firebase: fire.FirebaseConfig | null; discord: boolean } | null>(null);
  let email = $state("");
  let busy = $state("");
  let error = $state("");
  let sent = $state(false);
  api("GET", "/api/auth/providers").then((p) => (providers = p)).catch(() => {});

  const buttons = [["google", "Google"], ["microsoft", "Microsoft"], ["github", "GitHub"]] as const;

  async function run(which: string, job: () => Promise<void>) {
    error = ""; busy = which;
    try { await job(); }
    catch (e) { error = errText(e instanceof ApiError ? e.code : fire.fireError(e)); }
    finally { busy = ""; }
  }
  const withPopup = (which: fire.FireProvider) => run(which, async () => {
    const idToken = await fire.popup(providers!.firebase!, which);
    const r = await api("POST", "/api/auth/firebase", { idToken, intent });
    if (r.linked) onlinked?.(); else go("finish");
  });
  const mail = (e: Event) => { e.preventDefault(); run("mail", async () => { await fire.sendLink(providers!.firebase!, email.trim(), intent); sent = true; }); };
</script>

<!-- in the Home Screen web app a pop-up does not come back and a mail link opens Safari: say so instead -->
{#if intent === "login"}<CodeSignIn {auto} google={!!providers?.firebase?.providers.includes("google")} />{/if}
{#if iosApp()}
  {#if intent === "login"}<p class="hint">{t("ios.signIn")}</p>{/if}
{:else if inLite()}
  {#if intent === "link"}<p class="hint">{t("lite.link")}</p>{/if}
{:else if providers && (providers.firebase || providers.discord)}
  <div class="providers">
    {#if intent === "login"}<p class="or"><span>{t("auth.or")}</span></p>{/if}
    {#if providers.firebase}
      {#each buttons.filter(([id]) => providers!.firebase!.providers.includes(id)) as [id, label]}
        <button class="provider {id}" disabled={!!busy} onclick={() => withPopup(id)}><BrandMark name={id} /><span>{t(intent === "link" ? "auth.linkWith" : "auth.with", { name: label })}</span></button>
      {/each}
    {/if}
    {#if providers.discord}
      <a class="provider discord" href={"/api/auth/discord/start" + (intent === "link" ? "?intent=link" : "")}><BrandMark name="discord" /><span>{t(intent === "link" ? "auth.linkWith" : "auth.with", { name: "Discord" })}</span></a>
    {/if}
    {#if providers.firebase?.providers.includes("email")}
      {#if sent}
        <p class="auth-note" role="status">{t("auth.mailSent", { email })}</p>
      {:else}
        <form class="mail-row" onsubmit={mail}>
          <input class="input" type="email" required bind:value={email} autocomplete="email" placeholder={t("auth.email")} aria-label={t("auth.email")} />
          <button class="btn" disabled={!!busy}>{t("auth.sendLink")}</button>
        </form>
      {/if}
    {/if}
    {#if error}<p class="auth-msg" role="alert">{error}</p>{/if}
  </div>
{/if}
