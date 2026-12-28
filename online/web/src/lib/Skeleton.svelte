<script lang="ts">
  import { t } from "./i18n.svelte";
  let { rows = 3 }: { rows?: number } = $props();
</script>
<div class="skel" role="status" aria-label={t("common.loading")}>
  {#each Array(rows) as _}<div class="skel-row"><i></i><span><b></b><b></b></span></div>{/each}
</div>
