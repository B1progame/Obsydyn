<script lang="ts">
  // Ways to sign in, the recovery code and the desktop app.
  import { app, refreshDevices, addPasskey, makeRecoveryCode, passkeysSupported } from "../lib/state.svelte";
  import { api, ApiError } from "../lib/api";
  import { t, errText } from "../lib/i18n.svelte";
  import { toast } from "../lib/ui.svelte";
  import Icon from "../lib/Icon.svelte";
  import SignIn from "../lib/SignIn.svelte";

  let code = $state("");
  const wrap = async (f: () => Promise<unknown>) => { try { await f(); } catch (e) { toast(errText(e instanceof ApiError ? e.code : "generic")); } };
  const unlink = (provider: string) => wrap(async () => { await api("DELETE", "/api/identities/" + provider); await refreshDevices(); });
  const passkey = () => wrap(async () => { await addPasskey(); await refreshDevices(); toast(t("common.saved")); });
  const recovery = () => wrap(async () => { code = await makeRecoveryCode(); });
  async function copy() { await navigator.clipboard.writeText(code); toast(t("common.copied")); }
</script>

<section class="panel">
  <h2>{t("account.logins")}</h2>
  <div class="row-item compact"><span class="row-ic"><Icon name="key" /></span><span class="meta"><b>Passkey</b><span>{t("account.passkeys", { n: app.passkeys })}</span></span>
    {#if !app.demo}<button class="btn small" disabled={!passkeysSupported()} onclick={passkey}>{t("account.add")}</button>{/if}</div>
  {#each app.identities as i (i.provider + i.email)}
    <div class="row-item compact"><span class="row-ic"><Icon name="profile" /></span><span class="meta"><b>{i.via}</b><span>{i.email}</span></span><button class="btn small danger" onclick={() => unlink(i.provider)}>{t("account.unlink")}</button></div>
  {/each}
  {#if !app.demo}<SignIn intent="link" onlinked={() => { refreshDevices(); toast(t("account.linked")); }} />{/if}
</section>

<section class="panel">
  <h2>{t("account.recovery")}</h2>
  <p class="quiet">{t("account.recoveryHelp")}</p>
  {#if code}
    <div class="code-row"><code class="mono">{code}</code><button class="icon-btn" aria-label={t("common.copy")} onclick={copy}><Icon name="copy" /></button></div>
    <p class="hint">{t("account.recoveryOnce")}</p>
  {:else}
    <button class="btn" onclick={recovery}><Icon name="lock" />{t("account.recoveryMake")}</button>
  {/if}
</section>

<section class="panel">
  <h2>{t("account.app")}</h2>
  <p class="quiet">{t("account.appHelp")}</p>
  <a class="btn" href="#/link">{t("account.appLink")}</a>
</section>
