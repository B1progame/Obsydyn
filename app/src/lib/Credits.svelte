<script lang="ts">
  // The open-source parts shipped inside Obsydyn, with their licence texts (public/third-party.txt, and the Rust libraries in third-party-rust.txt).
  import Icon from './Icon.svelte'
  import { backHandlers, focusFirst } from './nav'
  let { onclose }: { onclose: () => void } = $props()
  let parts = $state<string[]>([])
  $effect(() => {
    const read = (f: string) => fetch(f).then(r => (r.ok ? r.text() : '')).catch(() => '')
    Promise.all(['/third-party.txt', '/third-party-rust.txt'].map(read)).then(t => { parts = t.join('\n\n').split(/\n\s*\n/).filter(Boolean); setTimeout(() => focusFirst(), 60) })
    backHandlers._page = onclose
    return () => { delete backHandlers._page }
  })
</script>

<div class="cr lg-scrim">
  <div class="panel lg" data-ov>
    <div class="lg-title">Third-party software</div>
    <div class="txt scroll lg-inset">
      {#each parts as p}
        <p data-f tabindex="-1" class:head={p.startsWith('## ')}>{p.replace(/^## /, '')}</p>
      {/each}
    </div>
    <div><button class="lg-pill pri" data-f data-default onclick={onclose}><Icon name="check" size={24} />Close</button></div>
  </div>
</div>

<style>
  .cr { z-index: 68; }
  .panel { width: 1120px; height: 900px; padding: 44px 52px 40px; display: flex; flex-direction: column; gap: 24px; }
  .txt { flex: 1; min-height: 0; overflow-y: auto; padding: 20px 26px; }
  p { white-space: pre-wrap; overflow-wrap: anywhere; font-size: 17px; line-height: 1.5; opacity: .8; margin: 0 0 14px; }
  p.head { font-size: 24px; font-weight: 600; opacity: 1; margin-top: 18px; }
</style>
