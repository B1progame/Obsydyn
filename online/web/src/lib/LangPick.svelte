<!-- The language on the pages before signing in: the system's own list, each name in its own language. -->
<script lang="ts">
  import Icon from "./Icon.svelte";
  import { i18n, setLang, t, LANGS, NAMES, type Lang } from "./i18n.svelte";
</script>

<label class="btn small pick"><Icon name="globe" /><span aria-hidden="true">{NAMES[i18n.lang]}</span>
  <select aria-label={t("profile.language")} value={i18n.lang} onchange={(e) => setLang(e.currentTarget.value as Lang)}>{#each LANGS as l}<option value={l} lang={l}>{NAMES[l]}</option>{/each}</select>
</label>

<style>
  .pick { position: relative; max-width: 100%; }
  .pick span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  select { position: absolute; inset: 0; width: 100%; opacity: 0; cursor: pointer; font-size: 16px; }
  option { background: var(--panel-2); color: var(--ink); }
  .pick:focus-within { outline: 2px solid var(--accent); outline-offset: 2px; }
</style>
