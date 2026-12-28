<script lang="ts">
  // Friends of the online account who are online (Home and Control Center). Shows nothing without a linked
  // account; in the Control Center it always offers the friends page.
  import Icon from './Icon.svelte'
  import { closeOv, hasOv } from './state.svelte'
  import { on, openFriends } from './online.svelte'
  import { tf } from './lang.svelte'
  let { button = false }: { button?: boolean } = $props()

  const v = $derived(on.v?.linked && on.v.approved ? on.v : null)
  const here = $derived(v?.friends.filter(f => f.online || f.unread) ?? [])
  function open(id = '') { if (hasOv('control')) closeOv('control'); openFriends(id) }
</script>

{#if v && (here.length || button)}
  <div class="os" aria-label="Friends online">
    {#each here.slice(0, 6) as f (f.id)}
      <button class="chip lg-inset" data-f onclick={() => open(f.id)}>
        <span class="av" data-raw>{f.name.slice(0, 1).toUpperCase()}<i class:on={f.online}></i></span>
        <span class="tx"><b data-raw>{f.name}</b><small>{f.unread ? (f.unread === 1 ? '1 new message' : tf('{0} new messages', f.unread)) : 'Online'}</small></span>
      </button>
    {/each}
    {#if button}<button class="chip lg-inset" data-f onclick={() => open()}><span class="av"><Icon name="users" size={22} /></span><span class="tx"><b>Friends page</b><small>{here.length ? tf('{0} online', here.filter(f => f.online).length) : 'Nobody is online'}</small></span></button>{/if}
  </div>
{/if}

<style>
  .os { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 8px; }
  .chip { display: flex; align-items: center; gap: 12px; padding: 8px 20px 8px 8px; border-radius: 32px; min-width: 0; max-width: 340px; border: 0; color: inherit; font: inherit; text-align: left; }
  .av { position: relative; width: 44px; height: 44px; flex: none; border-radius: 50%; display: grid; place-items: center; background: rgba(255, 255, 255, 0.1); font-weight: 680; }
  .av i { position: absolute; right: 0; bottom: 0; width: 11px; height: 11px; border-radius: 50%; background: #6b7080; }
  .av i.on { background: #6ee7a0; }
  .tx { display: flex; flex-direction: column; min-width: 0; }
  .tx b { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .tx small { color: var(--faint); font-size: 0.875rem; }
</style>
