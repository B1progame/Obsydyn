<script lang="ts">
  // Second step after Google, Microsoft, GitHub, Discord or an e-mail link: confirm, or create the account.
  import { api, ApiError } from "../lib/api";
  import { t, errText } from "../lib/i18n.svelte";
  import { route, go } from "../lib/route.svelte";
  import { finishSignIn, app } from "../lib/state.svelte";
  import { heldInvite, dropInvite } from "../lib/invite";
  import Gem from "../lib/Gem.svelte";
  import * as fire from "../lib/firebase";

  let ticket = $state<{ known: boolean; username: string | null; name: string; email: string; needsInvite?: boolean } | null>(null);
  let username = $state("");
  let displayName = $state("");
  let invite = $state(heldInvite());
  let mail = $state(fire.rememberedMail());
  let busy = $state(false);
  let error = $state("");
  const fromMail = route.name === "email";
  const intent = new URLSearchParams(location.search).get("fb");

  async function run(job: () => Promise<void>) {
    error = ""; busy = true;
    try { await job(); } catch (e) { error = errText(e instanceof ApiError ? e.code : fire.fireError(e)); } finally { busy = false; }
  }
  const load = async () => {
    ticket = await api("GET", "/api/auth/ticket");
    displayName = ticket!.name;
  };
  /** The page was opened from the link in the mail. */
  const useLink = (e?: Event) => {
    e?.preventDefault();
    run(async () => {
      const { firebase } = await api("GET", "/api/auth/providers");
      const emailLink = await fire.finishLink(firebase, mail.trim(), location.href);
      const r = await api("POST", "/api/auth/firebase", { emailLink, intent });
      fire.forgetMail();
      history.replaceState(null, "", "/");
      if (r.linked) { location.assign("/#/profile/linked"); return; }
      go("finish");
    });
  };
  const finish = (e: Event) => {
    e.preventDefault();
    run(async () => { await finishSignIn(ticket!.known ? {} : { username: username.trim().toLowerCase(), invite: invite.trim(), displayName: displayName.trim() || username.trim() }); dropInvite(); });
  };
  $effect(() => {
    if (fromMail) { if (mail && !busy && !error) useLink(); return; }
    if (route.id) error = errText(route.id); else run(load);
  });
</script>

<div class="auth">
  <main class="auth-main">
    <div class="auth-logo" role="img" aria-label="Obsydyn"><Gem size="100%" live wave={busy} /></div>
    <section class="auth-card glass">
      {#if fromMail}
        <h1>{t("auth.mailTitle")}</h1>
        <form class="stack" onsubmit={useLink}>
          <div class="field"><label for="em">{t("auth.mailAgain")}</label><input id="em" class="input" type="email" required bind:value={mail} autocomplete="email" /></div>
          <button class="btn primary big" disabled={busy}>{t("auth.next")}</button>
        </form>
      {:else if ticket?.known}
        <h1>{t("auth.signin.title")}</h1>
        <p class="quiet">{t("auth.asUser", { name: ticket.username ?? "", email: ticket.email })}</p>
        <form class="stack" onsubmit={finish}><button class="btn primary big" disabled={busy}>{t("land.login")}</button></form>
      {:else if ticket}
        <h1>{t("auth.create.title")}</h1>
        <p class="quiet">{ticket.email}</p>
        <form class="stack" onsubmit={finish}>
          <div class="field"><label for="u">{t("auth.username")}</label><input id="u" class="input" bind:value={username} required minlength="3" maxlength="24" pattern="[A-Za-z0-9_]+" autocapitalize="none" spellcheck="false" aria-describedby="uh" /><span id="uh" class="hint">{t("auth.usernameHelp")}</span></div>
          <div class="field"><label for="d">{t("auth.displayName")}</label><input id="d" class="input" bind:value={displayName} maxlength="40" /></div>
          {#if ticket.needsInvite !== false}<div class="field"><label for="i">{t("auth.invite")}</label><input id="i" class="input mono" required bind:value={invite} autocapitalize="none" spellcheck="false" autocomplete="off" aria-describedby="ih" /><span id="ih" class="hint">{t("auth.inviteHelp")}</span></div>{/if}
          <button class="btn primary big" disabled={busy}>{t("land.create")}</button>
        </form>
      {/if}
      {#if error}<p class="auth-msg" role="alert">{error}</p>{/if}
      <p class="auth-switch"><a class="link" href="#/signin">{t("auth.backSignin")}</a></p>
    </section>
  </main>
</div>
