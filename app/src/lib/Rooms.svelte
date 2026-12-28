<script lang="ts">
  // Settings, Display: the screens Obsydyn knows by room, and the edge spacing for TVs that cut the picture.
  import { tick } from 'svelte'
  import Row from './Row.svelte'
  import AskText from './AskText.svelte'
  import { gs, setG } from './state.svelte'
  import { living, rooms, rememberScreen, updateRoom, forget, current, lookAtScreen } from './living.svelte'
  import { ROOM_NAMES, SAFE_STEPS, type Room } from './rooms'
  import { tr, tf, raw } from './lang.svelte'
  let naming = $state<Room | null>(null)
  let pick = $state<string>(ROOM_NAMES[0])
  $effect(() => { lookAtScreen() })
  const list = $derived(rooms())
  const here = $derived(list.find(r => r.key === living.screen?.key))
  const sizeOf = (r: Room) => Math.round(parseFloat(r.text) * 100) + ' %'
  // remembering and forgetting take their own row away: the focus moves to the row just above instead of being lost
  async function stay(act: () => Promise<unknown>) {
    const all = () => [...document.querySelectorAll<HTMLElement>('.st [data-f]')]
    const i = all().indexOf(document.activeElement as HTMLElement)
    await act(); await tick()
    if (i > 0 && document.activeElement === document.body) all()[Math.min(i, all().length) - 1]?.focus()
  }
</script>

<Row label="Edge spacing" desc="Moves the interface inwards for a TV that cuts off the edges." kind="cycle" value={gs('safe_area', '0')} options={SAFE_STEPS.map(s => ({ v: String(s), l: s ? s + ' %' : tr('Off') }))} onchange={v => setG('safe_area', String(v))} />
<div class="sub">{tr('Screens in the house')}</div>
{#if living.screen && !here}
  <Row label="Room for this screen" desc={living.screen.name + '  ·  ' + living.screen.w + ' × ' + living.screen.h} kind="cycle" value={pick} options={ROOM_NAMES.map(n => ({ v: n, l: tr(n) }))} onchange={v => (pick = String(v))} />
  <Row label="Remember this screen" desc="Keeps interface size, edge spacing, sound output, HDR and night mode as they are now." kind="button" value="Remember" onclick={() => stay(() => rememberScreen(pick))} />
{/if}
{#each list as r (r.key)}
  <Row label={tr(r.name)} desc={tf('Interface {0}, edge spacing {1}', sizeOf(r), raw(r.safe + ' %')) + (r.key === living.screen?.key ? '  ·  ' + tr('Connected now') : '')} kind="button" value="Rename" onclick={() => (naming = r)} />
  {#if r.key === living.screen?.key}
    <Row label="Save the current settings for this room" kind="button" value="Save" onclick={async () => updateRoom(r.key, await current())} />
  {/if}
  <Row label={tf('Forget {0}', tr(r.name))} kind="button" value="Forget" onclick={() => stay(() => forget(r.key))} />
{/each}
{#if naming}<AskText title={tr('Name of the room')} value={naming.name} onsave={v => { if (v.trim()) updateRoom(naming!.key, { name: v.trim().slice(0, 30) }) }} onclose={() => (naming = null)} />{/if}

<style>
  .sub { font-size: 0.9375rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--dim); margin: 40px 6px 14px; }
</style>
