<script lang="ts">
  // Asked once, for a screen Obsydyn has not seen before: remember how things are set for this room?
  import Sheet from './Sheet.svelte'
  import Icon from './Icon.svelte'
  import { closeOv } from './state.svelte'
  import { backHandlers } from './nav'
  import { living, rememberScreen } from './living.svelte'
  import { ROOM_NAMES } from './rooms'
  import { tr, tf } from './lang.svelte'
  $effect(() => { backHandlers.room = () => closeOv('room'); return () => { delete backHandlers.room } })
</script>

<Sheet eyebrow="New screen" title={living.screen ? tf('{0} is connected', living.screen.name || tr('A screen')) : tr('A screen')} sub="Should Obsydyn remember the size of the interface, the edge spacing, the sound output, HDR and night mode for it? Set them up first, or remember now and change them later in Settings, Display." z={88}>
  {#snippet mark()}<Icon name="media" size={54} />{/snippet}
  {#snippet actions()}
    {#each ROOM_NAMES as n, i}<button class="lg-pill" class:pri={i === 0} data-f data-default={i === 0 ? '' : undefined} onclick={() => { rememberScreen(n); closeOv('room') }}>{tr(n)}</button>{/each}
    <button class="lg-pill" data-f onclick={() => closeOv('room')}>Not now</button>
  {/snippet}
</Sheet>
