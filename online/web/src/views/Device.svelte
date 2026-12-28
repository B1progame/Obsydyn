<script lang="ts">
  // The product itself, drawn at small size inside a screen on a stand.
  import { t, i18n, tx } from "../lib/i18n.svelte";
  import Avatar from "../lib/Avatar.svelte";
  import Icon from "../lib/Icon.svelte";
</script>

<figure class="device" role="img" aria-label={t("land.device")}>
  <div class="tv" aria-hidden="true">
    <div class="screen">
      <div class="m-title">{t("home.hello")} Player</div>
      <div class="m-friends">{#each ["Mia", "Jonas", "Nora", "Lena"] as n, i}<span><Avatar name={n} size={34} online={i < 3} /><b>{n}</b></span>{/each}</div>
      <div class="m-grid">
        <div class="m-card">
          <b>{t("home.continue")}</b>
          <span class="m-row"><Avatar name="Mia" size={24} /><span>{tx("Kiste liegt am Leuchtturm.", "The chest is by the lighthouse.")}</span></span>
          <span class="m-row"><Avatar name="Jonas" size={24} /><span>{tx("Revanche um acht?", "Rematch at eight?")}</span></span>
          <span class="m-row"><Avatar name="Lena" size={24} /><span>{tx("Kapitel 7 geschafft.", "Chapter 7 done.")}</span></span>
        </div>
        <div class="m-card">
          <b>{t("home.party")}</b>
          <span class="m-tiles"><i><Avatar name="Jonas" size={28} /></i><i><Avatar name="Nora" size={28} /></i></span>
          <span class="m-join">{t("party.join")}</span>
        </div>
      </div>
      <div class="m-dock">{#each ["home", "chat", "party", "games", "profile"] as ic, i}<span class:on={i === 0}><Icon name={ic} /></span>{/each}</div>
    </div>
  </div>
  <div class="stand" aria-hidden="true"></div>
  <div class="floaty glass f-a" aria-hidden="true"><Avatar name="Mia" size={32} /><span><b>Mia</b><small>{tx("Kiste liegt am Leuchtturm.", "The chest is by the lighthouse.")}</small></span></div>
  <div class="floaty glass f-b" aria-hidden="true"><Icon name="party" /><span><b>{t("home.party")}</b><small>{t("party.of", { n: 3 })}</small></span></div>
  <div class="floaty glass f-c" aria-hidden="true"><Icon name="lock" /><span><b>{t("chat.e2e")}</b></span></div>
</figure>
