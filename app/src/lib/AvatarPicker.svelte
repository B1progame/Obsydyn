<script lang="ts">
  // Choosing a profile picture: 120 drawn pictures by style, or a photo from this PC (made square
  // and small here, so it is stored with the profile and never uploaded anywhere).
  import Icon from './Icon.svelte'
  import { focusFirst, backHandlers } from './nav'
  import { toast } from './state.svelte'
  import { tr } from './lang.svelte'
  import AvatarDraw from './AvatarDraw.svelte'
  let drawing = $state(false)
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

<div class="ap lg-scrim">
  <div class="panel lg" data-ov>
    <header class="lg-rise" style:--i="0">
      <span class="lg-orb"><Icon name="user" size={30} sw={1.5} /></span>
      <div class="ttl">
        <div class="lg-title">Choose a picture</div>
        <div class="lg-sub">Pick a drawn picture, or a photo from this PC. Photos never leave it.</div>
      </div>
    </header>
    <div class="tabs lg-inset quiet lg-rise" style:--i="1">
      {#each STYLES as s, i}<button class="lg-pill sm" class:pri={i === style} data-f onclick={() => (style = i)}>{tr(s)}</button>{/each}
    </div>
    <div class="grid">
      {#each shown as id, n (id)}
        <button class="pic lg-inset lg-rise" class:on={id === value} style:--i={(n % 5) + 2} data-f data-default={id === value ? '' : undefined} onclick={() => onpick(id)} aria-label={tr('Picture') + ' ' + id}>
          <img src="/avatars/{id}.svg" alt="" draggable="false" />
          {#if id === value}<span class="ck"><Icon name="check" size={20} sw={2.4} /></span>{/if}
        </button>
      {/each}
    </div>
    <div class="acts">
      <div class="grp">
        <button class="lg-pill sm" data-f onclick={() => file?.click()}><Icon name="image" size={22} />Use a photo from this PC</button>
        <button class="lg-pill sm" data-f onclick={() => (drawing = true)}><Icon name="pen" size={22} />{tr('Draw one')}</button>
        {#if value}<button class="lg-pill sm" data-f onclick={() => onpick('')}>Use my initial</button>{/if}
      </div>
      <button class="lg-pill sm quiet" data-f onclick={oncancel}>Cancel</button>
    </div>
    <input bind:this={file} type="file" accept="image/*" hidden onchange={own} />
  </div>
</div>
{#if drawing}<AvatarDraw oncancel={() => (drawing = false)} onpick={v => { drawing = false; onpick(v) }} />{/if}

<style>
  .ap { z-index: 72; }
  .panel { width: 1320px; padding: 40px 48px 36px; display: flex; flex-direction: column; gap: 24px; }
  header { display: flex; align-items: center; gap: 22px; }
  header .lg-orb { --s: 64px; }
  .ttl { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
  .tabs { display: flex; gap: 6px; padding: 8px; border-radius: 999px; align-self: flex-start; }
  .tabs .lg-pill { height: 52px; padding: 0 24px; }
  .tabs .lg-pill:not(.pri):not(:focus) { background: transparent; box-shadow: none; color: var(--dim); }
  .grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 16px; padding: 10px; margin: -10px; }
  .pic { height: 172px; display: grid; place-items: center; transition: transform 0.25s var(--ease), box-shadow 0.25s, background 0.25s; }
  .pic img { width: 128px; height: 128px; border-radius: 50%; display: block; box-shadow: 0 8px 22px -6px rgba(0, 0, 0, 0.55); transition: transform 0.35s var(--spring); }
  .pic:focus img { transform: scale(1.1); }
  .pic.on:not(:focus) { box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.3), 0 0 0 2.5px color-mix(in srgb, var(--ac) 80%, #fff); background: linear-gradient(180deg, color-mix(in srgb, var(--ac) 26%, rgba(255, 255, 255, 0.08)), color-mix(in srgb, var(--ac) 8%, rgba(255, 255, 255, 0.02))); }
  .ck { position: absolute; top: 14px; right: 14px; width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center; color: #fff; background: var(--ac); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.5), 0 4px 12px rgba(0, 0, 0, 0.4); }
  .acts { display: flex; gap: 14px; justify-content: space-between; align-items: center; padding-top: 22px; border-top: 1px solid rgba(255, 255, 255, 0.1); }
  .grp { display: flex; gap: 14px; flex-wrap: wrap; }
</style>
