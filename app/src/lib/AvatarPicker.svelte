<script lang="ts">
  // Choosing a profile picture: 120 drawn pictures by style, or a photo from this PC (made square
  // and small here, so it is stored with the profile and never uploaded anywhere).
  import Icon from './Icon.svelte'
  import { focusFirst, backHandlers } from './nav'
  import { toast } from './state.svelte'
  let { value = '', onpick, oncancel }: { value?: string; onpick: (v: string) => void; oncancel: () => void } = $props()

  const STYLES = ['Planets', 'Mountains', 'Waves', 'Gems', 'Flowers', 'Shapes', 'Auroras', 'Creatures']
  const ids = Array.from({ length: 120 }, (_, i) => 'a' + String(i + 1).padStart(3, '0'))
  const startAt = (v: string) => (/^a\d{3}$/.test(v) ? Math.floor((Number(v.slice(1)) - 1) / 15) : 0)
  let style = $state(0)
  $effect.pre(() => { style = startAt(value) })
  const shown = $derived(ids.slice(style * 15, style * 15 + 15))
  let file = $state<HTMLInputElement | null>(null)

  $effect(() => { style; setTimeout(() => focusFirst('.grid [data-default], .grid [data-f]'), 60) })
  $effect(() => { backHandlers._page = oncancel; return () => { delete backHandlers._page } })

  async function own(e: Event) {
    const f = (e.target as HTMLInputElement).files?.[0]
    if (!f) return
    if (!f.type.startsWith('image/')) { toast('That is not a picture'); return }
    const img = new Image()
    img.src = URL.createObjectURL(f)
    try { await img.decode() } catch { toast('This picture cannot be read'); return }
    const c = document.createElement('canvas')
    c.width = c.height = 256
    const s = Math.min(img.naturalWidth, img.naturalHeight)
    c.getContext('2d')!.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, 256, 256)
    URL.revokeObjectURL(img.src)
    onpick(c.toDataURL('image/jpeg', 0.88))
  }
</script>

<div class="ap" data-ov>
  <div class="panel glass">
    <div class="h2">Choose a picture</div>
    <div class="tabs">
      {#each STYLES as s, i}<button class="chip" class:on={i === style} data-f onclick={() => (style = i)}>{s}</button>{/each}
    </div>
    <div class="grid">
      {#each shown as id (id)}
        <button class="pic plain" class:on={id === value} data-f data-default={id === value ? '' : undefined} onclick={() => onpick(id)} aria-label="Picture {id}"><img src="/avatars/{id}.svg" alt="" draggable="false" /></button>
      {/each}
    </div>
    <div class="acts">
      <button class="btn" data-f onclick={() => file?.click()}><Icon name="image" size={22} />Use a photo from this PC</button>
      {#if value}<button class="btn" data-f onclick={() => onpick('')}>Use my initial</button>{/if}
      <button class="btn" data-f onclick={oncancel}>Cancel</button>
    </div>
    <input bind:this={file} type="file" accept="image/*" hidden onchange={own} />
  </div>
</div>

<style>
  .ap { position: absolute; inset: 0; z-index: 72; background: rgba(4, 5, 9, 0.74); backdrop-filter: blur(24px); display: grid; place-items: center; }
  .panel { width: 1320px; border-radius: 44px; padding: 40px 44px; display: flex; flex-direction: column; gap: 22px; }
  .tabs { display: flex; gap: 10px; flex-wrap: wrap; }
  .chip { height: 50px; padding: 0 22px; border-radius: 25px; background: rgba(255, 255, 255, 0.07); border: 1px solid var(--line); color: var(--dim); font-weight: 650; font-size: 1.0625rem; }
  .chip.on { background: #fff; color: #0a0c14; }
  .chip:focus { box-shadow: 0 0 0 3px var(--ac); }
  .grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 22px; justify-items: center; padding: 8px 0; }
  .pic { width: 168px; height: 168px; border-radius: 50%; overflow: hidden; transition: transform 0.2s, box-shadow 0.2s; }
  .pic img { width: 100%; height: 100%; display: block; }
  .pic.on { box-shadow: 0 0 0 4px var(--ac); }
  .pic:focus { transform: scale(1.08); box-shadow: 0 0 0 5px #fff, 0 20px 50px rgba(0, 0, 0, 0.5); }
  .acts { display: flex; gap: 14px; flex-wrap: wrap; }
</style>
