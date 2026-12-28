<script lang="ts">
  import LangPick from "../lib/LangPick.svelte";
  import { login, register, passkeysSupported } from "../lib/state.svelte";
  import { ApiError } from "../lib/api";
  import { t, errText, i18n } from "../lib/i18n.svelte";
  import { calm } from "../lib/ui.svelte";
  import { heldInvite, dropInvite } from "../lib/invite";
  import Icon from "../lib/Icon.svelte";
  import SignIn from "../lib/SignIn.svelte";
  import { inLite } from "../lib/platform";
  import Gem from "../lib/Gem.svelte";

  let { mode }: { mode: "signin" | "register" } = $props();
  // Obsydyn Lite leads with the QR code, the passkey comes after
  const lite = inLite();

  let step = $state(1);
  let username = $state("");
  let displayName = $state("");
  let invite = $state(heldInvite());
  const byLink = !!heldInvite();
  let phase = $state<"idle" | "wait" | "done" | "failed">("idle");
  let error = $state("");
  let tried = $state(false);

  const supported = passkeysSupported();
  const userError = $derived(
    !username.trim() ? "auth.v.userEmpty"
    : username.trim().length < 3 ? "auth.v.userShort"
    : !/^[A-Za-z0-9_]{3,24}$/.test(username.trim()) ? "auth.v.userChars" : "");
  const steps = ["auth.step.name", "auth.step.invite", "auth.step.passkey"];

  $effect(() => { mode; step = 1; phase = "idle"; error = ""; tried = false; });

  // the check mark stays long enough to be seen before the app takes over
  const celebrate = async () => { phase = "done"; dropInvite(); await new Promise((r) => setTimeout(r, calm() ? 0 : 900)); };

  async function attempt(job: () => Promise<void>) {
    error = ""; phase = "wait";
    try { await job(); }
    catch (e) {
      const code = e instanceof ApiError ? e.code : "generic";
      error = errText(code); phase = "failed";
      if (mode === "register") {
        if (code === "username_taken" || code === "bad_username") step = 1;
        else if (code === "invite_invalid" || code === "invite_required") step = 2;
      }
    }
  }
  const signIn = () => attempt(() => login(celebrate));
  function next(e: Event) {
    e.preventDefault();
    tried = true;
    if (step === 1 && userError) return;
    if (step < 3) { step += 1; tried = false; error = ""; phase = "idle"; return; }
    attempt(() => register(username.trim().toLowerCase(), invite.trim(), displayName.trim() || username.trim(), celebrate));
  }
  const back = () => { step -= 1; error = ""; tried = false; phase = "idle"; };
  const focus = (el: HTMLInputElement) => { if (matchMedia("(hover: hover)").matches) el.focus(); };
</script>

<div class="auth">
  <header class="auth-top">
    <a class="btn small" href="#/"><Icon name="back" />{t("auth.backHome")}</a>
    <LangPick />
  </header>

  <main class="auth-main">
    <div class="auth-logo" class:wait={phase === "wait"} class:done={phase === "done"} role="img" aria-label="Obsydyn">
      <Gem size="100%" live wave={phase === "wait"} />
      {#if phase === "done"}<span class="auth-check" aria-hidden="true"><svg viewBox="0 0 24 24"><path pathLength="1" d="M5 12.5l4.5 4.5L19 7.5" /></svg></span>{/if}
    </div>

    <section class="auth-card glass" class:failed={phase === "failed"}>
      {#if phase === "done"}
        <div class="auth-done" role="status">
          <h1>{t(mode === "signin" ? "auth.done.signin" : "auth.done.register")}</h1>
          <p class="quiet">{t("auth.done.sub")}</p>
        </div>
      {:else if mode === "signin" && lite}
        <h1>{t("auth.signin.title")}</h1>
        {#if error}<p class="auth-msg" role="alert">{error}</p>{/if}
        <SignIn auto />
        {#if supported}<button class="btn" disabled={phase === "wait"} onclick={signIn}><Icon name="key" />{t(phase === "wait" ? "auth.working" : phase === "failed" ? "auth.again" : "auth.login")}</button>{/if}
        <p class="auth-switch">{t("land.invited")} <a class="link" href="#/register">{t("land.create")}</a></p>
      {:else if mode === "signin"}
        <h1>{t("auth.signin.title")}</h1>
        <p class="quiet">{t("auth.signin.sub")}</p>
        {#if !supported}<p class="err" role="alert">{t("auth.noWebauthn")}</p>{/if}
        {#if error}<p class="auth-msg" role="alert">{error}</p>{/if}
        <button class="btn primary big" disabled={phase === "wait" || !supported} onclick={signIn}><Icon name="key" />{t(phase === "wait" ? "auth.working" : phase === "failed" ? "auth.again" : "auth.login")}</button>
        <p class="hint">{t("auth.passkeyHint")}</p>
        <SignIn />
        <p class="auth-switch">{t("land.invited")} <a class="link" href="#/register">{t("land.create")}</a></p>
      {:else}
        <h1>{t(byLink ? "auth.invited" : "auth.create.title")}</h1>
        {#if byLink}<p class="quiet">{t("auth.invitedText")}</p>{/if}
        <ol class="auth-steps">
          {#each steps as key, i}
            <li class:on={step === i + 1} class:past={step > i + 1} aria-current={step === i + 1 ? "step" : undefined}><i></i><span>{t(key)}</span></li>
          {/each}
        </ol>
        <form class="stack" onsubmit={next} novalidate>
          {#key step}
            <div class="stack auth-step">
              {#if step === 1}
                <div class="field"><label for="u">{t("auth.username")}</label>
                  <input id="u" class="input" use:focus bind:value={username} autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="24" aria-invalid={tried && !!userError} aria-describedby="uh" />
                  <span id="uh" class="hint" class:err={tried && !!userError}>{t(tried && userError ? userError : "auth.usernameHelp")}</span></div>
                <div class="field"><label for="d">{t("auth.displayName")}</label>
                  <input id="d" class="input" bind:value={displayName} maxlength="40" aria-describedby="dh" />
                  <span id="dh" class="hint">{t("auth.displayHelp")}</span></div>
              {:else if step === 2}
                <div class="field"><label for="i">{t("auth.invite")}</label>
                  <input id="i" class="input mono" use:focus required bind:value={invite} autocapitalize="none" spellcheck="false" autocomplete="off" aria-describedby="ih" />
                  <span id="ih" class="hint">{t(byLink ? "auth.inviteFilled" : "auth.inviteHelp")}</span></div>
              {:else}
                <p class="auth-who"><b>{displayName.trim() || username.trim()}</b><span>@{username.trim().toLowerCase()}</span></p>
                <p class="quiet">{t("auth.passkeyHint")}</p>
              {/if}
            </div>
          {/key}
          {#if !supported}<p class="err" role="alert">{t("auth.noWebauthn")}</p>{/if}
          {#if error}<p class="auth-msg" role="alert">{error}</p>{/if}
          <div class="auth-row">
            {#if step > 1}<button type="button" class="btn big" onclick={back} disabled={phase === "wait"}>{t("auth.back")}</button>{/if}
            <button class="btn primary big grow" disabled={phase === "wait" || (step === 3 && !supported)}>
              {#if step === 3}<Icon name="key" />{t(phase === "wait" ? "auth.working" : phase === "failed" ? "auth.again" : "auth.makeKey")}{:else}{t("auth.next")}{/if}
            </button>
          </div>
        </form>
        {#if step === 1}<SignIn />{/if}
        <p class="auth-switch">{t("auth.haveAccount")} <a class="link" href="#/signin">{t("land.login")}</a></p>
      {/if}
    </section>

    <a class="btn auth-demo" href="/?demo#/home">{t("land.demo")}</a>
  </main>
</div>
