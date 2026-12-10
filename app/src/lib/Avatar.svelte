<script lang="ts">
  // A profile's picture: one of the drawn pictures, the person's own photo, or their initial.
  import { gs } from './state.svelte'
  import { avatarGradient } from './util'
  let { id, name, pic = undefined }: { id?: number | string | null; name: string; pic?: string } = $props()
  const src = $derived.by(() => {
    const v = pic ?? (id != null ? gs('avatar:' + id, '') : '')
    return v.startsWith('data:image/') ? v : /^a\d{3}$/.test(v) ? `/avatars/${v}.svg` : ''
  })
</script>

{#if src}<img class="avimg" {src} alt="" draggable="false" />{:else}<span class="avtxt" style:background={avatarGradient(name || 'x')}>{(name || '?')[0].toUpperCase()}</span>{/if}

<style>
  .avimg, .avtxt { position: absolute; inset: 0; width: 100%; height: 100%; border-radius: 50%; object-fit: cover; display: grid; place-items: center; }
</style>
