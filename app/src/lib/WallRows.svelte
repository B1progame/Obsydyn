<script lang="ts">
  // Settings, Look: which own picture, and how much it is darkened.
  import Row from './Row.svelte'
  import Icon from './Icon.svelte'
  import { pv, setP, toast, openOv } from './state.svelte'
  import { api, type Shot } from './api'
  import { minDim } from './wallcontrast'
  import { setOwnWall } from './ownwall'
  import { tr } from './lang.svelte'

  const kind = $derived(pv('wall', 'theme'))
  let shots = $state<Shot[] | null>(null)
  let file = $state<HTMLInputElement>()

  async function use(src: string) { if (await setOwnWall(src)) shots = null }
  function fromPc() {
    const f = file?.files?.[0]
    if (!f) return
    const r = new FileReader()
    r.onload = () => use(String(r.result))
    r.readAsDataURL(f)
    file!.value = ''
  }
  async function fromShots() {
    shots = await api.listScreenshots().then(l => l.slice(0, 12)).catch(() => [])
    if (!shots.length) toast('No screenshots yet')
  }
  const floor = $derived(kind === 'picture' ? minDim(parseFloat(pv('wall_pic_lum', '1'))) : kind === 'gameart' ? minDim(0.8) : 0)
</script>

{#if kind === 'picture'}
  <Row label="Browse your pictures" desc="The Pictures folder and your screenshots, with the controller." kind="button" value="Browse" onclick={() => openOv('picpick')} />
  <Row label="Picture from your screenshots" kind="button" value="Choose" onclick={fromShots} />
  {#if shots?.length}
    <div class="grid">{#each shots as s (s.path)}<button data-f aria-label={s.title} onclick={async () => use(await api.screenshotImage(s.path))}><img src={s.thumb} alt="" /></button>{/each}</div>
  {/if}
  <Row label="Picture from this PC" desc="Opens the file window of the system." kind="button" value="Browse" onclick={() => file?.click()} />
  <input bind:this={file} type="file" accept="image/*" hidden onchange={fromPc} />
{/if}
{#if kind === 'picture' || kind === 'gameart' || kind === 'gradient'}
  <Row label="Darken the background" desc={floor > 0 ? tr('A bright picture is always darkened enough to keep text readable.') : ''} kind="slider" pct={parseFloat(pv('wall_dim', '0.3'))} onchange={v => setP('wall_dim', String(v))} />
{/if}

<style>
  .grid { display: flex; flex-wrap: wrap; gap: 14px; padding: 8px; }
  .grid button { width: 220px; height: 124px; border-radius: 18px; overflow: hidden; border: 1px solid var(--line); padding: 0; background: none; }
  .grid button:focus { outline: 3px solid var(--ac); outline-offset: 3px; }
  .grid img { width: 100%; height: 100%; object-fit: cover; }
</style>
