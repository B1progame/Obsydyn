<script lang="ts">
  // The parents of a child: one switch for every adult, any number of them.
  import Row from './Row.svelte'
  import PinHint from './PinHint.svelte'
  import { raw } from './lang.svelte'
  import { acct, adults } from './roles.svelte'

  let { chosen = [], child = null, center = false, onpick }: { center?: boolean; chosen?: number[]; child?: number | null; onpick: (ids: number[]) => void } = $props()
</script>

{#each adults().filter(p => p.id !== child) as p (p.id)}
  <Row who={{ id: p.id, name: p.name }} label={raw(p.name)} desc={p.id === acct.admin ? 'PC admin' : 'Adult'} kind="toggle" on={chosen.includes(p.id!)} onchange={(v) => onpick(v ? [...chosen.filter(x => x !== p.id), p.id!] : chosen.filter(x => x !== p.id))} />
{/each}
<PinHint ids={chosen} {center} />
