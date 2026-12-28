<script lang="ts">
  // A new group, as on the website: a name and up to seven friends. The server has no way to rename a group or
  // to add or remove people later, here or there.
  import { on } from '../online.svelte'
  import { tr, tf, raw } from '../lang.svelte'
  import Keys from '../Keys.svelte'
  import TextCaret from '../TextCaret.svelte'
  import { createGroup } from './social.svelte'

  let { onclose, oncreated }: { onclose: () => void; oncreated: (id: string) => void } = $props()
  let name = $state(''), chosen = $state<string[]>([]), busy = $state(false)
  const friends = $derived((on.v?.friends ?? []).filter(f => !f.blocked))
  const toggle = (id: string) => (chosen = chosen.includes(id) ? chosen.filter(c => c !== id) : chosen.length < 7 ? [...chosen, id] : chosen)
  async function create() {
    if (busy || !name.trim() || !chosen.length) return
    busy = true
    const id = await createGroup(name.trim(), chosen)
    busy = false
    if (id) oncreated(id)
  }
  export const back = () => false
</script>

<div class="sub lg-scrim">
  <div class="sheet lg" data-ov>
    <div class="lg-title">{tr('New group')}</div>
    <div class="field lg-field"><TextCaret value={name} placeholder="Group name" /></div>
    <Keys bind:value={name} onenter={create} max={40} phone={false} />
    <div class="lg-sub">{tr('Choose members')}</div>
    <div class="picks">
      {#each friends as f (f.id)}
        <button class="lg-pill sm" class:pri={chosen.includes(f.id)} data-f aria-pressed={chosen.includes(f.id)} onclick={() => toggle(f.id)}><span data-raw>{f.name}</span></button>
      {:else}<small>{tr('No friends yet. Add one with their account name.')}</small>{/each}
    </div>
    <small class="note">{tr('Every message is sealed separately for each device of each member. The member list comes from the server: check that you know everyone.')}</small>
    <div class="row">
      <span class="sp"></span>
      <button class="lg-pill" data-f onclick={onclose}>{tr('Cancel')}</button>
      <button class="lg-pill pri" data-f data-default disabled={busy || !name.trim() || !chosen.length} onclick={create}>{tr('Create group')}</button>
    </div>
    {#if on.error}<p class="err" role="alert">{on.error}</p>{/if}
  </div>
</div>
