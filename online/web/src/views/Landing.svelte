<script lang="ts">
  import LangPick from "../lib/LangPick.svelte";
  import { t, tx } from "../lib/i18n.svelte";
  import Brand from "../lib/Brand.svelte";
  import Icon from "../lib/Icon.svelte";
  import Avatar from "../lib/Avatar.svelte";
  import Device from "./Device.svelte";
  import { reveal } from "../lib/fx";
  import { go } from "../lib/route.svelte";

  // invite links open the create-account page straight away
  if (new URLSearchParams(location.search).has("invite") && !location.hash) go("register");
</script>

<div class="land">
  <header class="land-top glass">
    <Brand />
    <LangPick />
  </header>

  <main>
    <section class="hero">
      <div class="hero-text">
        <h1>{t("land.title")}</h1>
        <p class="lead">{t("land.sub")}</p>
        <div class="hero-actions">
          <a class="btn primary big" href="#/signin"><Icon name="key" />{t("land.signin")}</a>
          <a class="btn big" href="/?demo#/home">{t("land.demo")}</a>
        </div>
        <p class="hero-invite">{t("land.invited")} <a class="link" href="#/register">{t("land.create")}</a></p>
      </div>
      <Device />
    </section>

    <section class="feature glass" use:reveal>
      <div><h2>{t("land.f1.h")}</h2><p>{t("land.f1.p")}</p></div>
      <div class="f-friends" aria-hidden="true">
        {#each [["Mia", true], ["Jonas", true], ["Lena", false], ["Tarek", false], ["Nora", true]] as [n, on]}
          <span><Avatar name={n as string} size={64} online={on as boolean} /><b>{n}</b></span>
        {/each}
      </div>
    </section>

    <section class="feature flip glass" use:reveal>
      <div><h2>{t("land.f2.h")}</h2><p>{t("land.f2.p")}</p></div>
      <div class="f-chat" aria-hidden="true">
        <span class="bubble">{tx("Kiste liegt am Leuchtturm.", "The chest is by the lighthouse.")}</span>
        <span class="bubble mine">{tx("Bin unterwegs.", "On my way.")}</span>
        <span class="f-safety"><Icon name="lock" /><span>48213 90574 11862 30945</span></span>
      </div>
    </section>

    <section class="feature glass" use:reveal>
      <div><h2>{t("land.f3.h")}</h2><p>{t("land.f3.p")}</p></div>
      <div class="f-party" aria-hidden="true">
        {#each ["Player", "Mia", "Jonas", "Lena", "Nora"] as n, i}<span class="tile" class:talking={i === 1}><Avatar name={n} size={44} /></span>{/each}
      </div>
    </section>

    <section class="feature flip glass" use:reveal>
      <div><h2>{t("land.f4.h")}</h2><p>{t("land.f4.p")}</p></div>
      <div class="f-family" aria-hidden="true">
        {#each [42, 58, 35, 66, 48, 92, 74] as h}<i style="transform:scaleY({h / 100})"></i>{/each}
      </div>
    </section>
  </main>

  <footer class="land-foot"><Brand /><p>{t("land.license")}</p></footer>
</div>
