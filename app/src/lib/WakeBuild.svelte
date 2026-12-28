<script lang="ts">
  // The chosen devices in 3D: they build themselves out of small cubes, then a stream of cubes flies to
  // the screen, which lights up only when the device can wake the PC. Afterwards they stay and move with
  // what is pressed. Without WebGL the flat drawings stand in.
  import Device3D from './Device3D.svelte'
  import PadArt from './PadArt.svelte'
  import Icon from './Icon.svelte'
  import { getPads } from './padsrc.svelte'
  import { tr } from './lang.svelte'
  import { modelOf, padFor, type WakeDev } from './wakershape'

  let { devices }: { devices: WakeDev[] } = $props()
  const shown = $derived(devices.slice(0, 3))
  const items = $derived(shown.map(d => ({ kind: modelOf(d), armed: d.state === 'armed', pad: d.group === 'controller' ? () => padFor(d, shown, getPads()) : undefined })))
  const typing = $derived(shown.some(d => d.group === 'keyboard'))
</script>

<div class="stage">
  <Device3D {items} view="scene" label={shown.map(d => d.name).join(', ')}>
    {#snippet fallback()}
      <div class="flat">
        {#each shown as d (d.group + d.id)}
          <span class:ok={d.state === 'armed'}>
            {#if d.group === 'controller'}<PadArt ps={modelOf(d) === 'ps'} b={Array(18).fill(0)} ax={[0, 0, 0, 0]} idle={d.state !== 'armed'} />{:else}<Icon name={d.group === 'keyboard' ? 'keyboard' : 'mouse'} size={96} sw={1.2} />{/if}
          </span>
        {/each}
      </div>
    {/snippet}
  </Device3D>
  {#if devices.length > 3}<span class="more lg-inset">+{devices.length - 3}</span>{/if}
</div>
{#if typing}<p class="note">{tr('Key presses only move the picture. Nothing is stored or sent.')}</p>{/if}

<style>
  .stage { position: relative; flex: none; height: clamp(320px, 432px, 460px); }
  .flat { display: flex; align-items: center; justify-content: center; gap: 48px; height: 100%; }
  .flat span { width: clamp(140px, 24%, 320px); display: grid; place-items: center; color: var(--dim); }
  .flat span.ok { color: var(--ac); }
  .flat :global(svg.pad) { width: 100%; height: auto; }
  .more { position: absolute; left: 14px; bottom: 10px; padding: 6px 16px; border-radius: 999px; font-weight: 700; }
  .note { margin: 0; color: var(--dim); font-size: 0.95rem; }
</style>
