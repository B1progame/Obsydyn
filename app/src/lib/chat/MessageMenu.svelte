<script lang="ts">
  // What can be done with one message: react, look at its media, take it back.
  import { tr } from '../lang.svelte'
  import type { Message } from '../online.svelte'
  import ChatIcon from './ChatIcon.svelte'
  import { REACTIONS } from './web/media/payload'
  import { chat, react, deleteSoon, load, pause, directWorks, myId } from './engine.svelte'

  let { m, onclose, onview, onreplay, onreport }: { m: Message; onclose: () => void; onview: (m: Message, i: number) => void; onreplay: (m: Message) => void; onreport: (m: Message) => void } = $props()
  const labels: Record<string, string> = { heart: 'Heart', up: 'Thumbs up', thumbdown: 'Thumbs down', laugh: 'Laughing', exclaim: 'Wow', ask: 'Question' }
  const missing = $derived((m.media ?? []).filter(i => !chat.urls[i.id]))
  const loading = $derived(missing.filter(i => chat.states[i.id]?.phase === 'loading'))
  // closing takes `m` away, so it is taken first
  const then = (f: (x: Message) => void) => () => { const x = m; onclose(); f(x) }
</script>

<div class="scrim lg-scrim">
  <div class="sheet lg" data-ov>
    <div class="lg-title">{tr('Message')}</div>
    <div class="row">
      {#each REACTIONS as r (r)}
        <button class="lg-pill rx" data-f data-default={r === 'heart' ? '' : undefined} aria-pressed={m.rx?.[myId()] === r} aria-label={tr(labels[r])} title={tr(labels[r])} onclick={then(x => react(x, r))}><ChatIcon name={r} size={26} /></button>
      {/each}
    </div>
    <div class="col">
      {#if m.media?.some(i => chat.urls[i.id])}<button class="lg-pill" data-f onclick={then(x => onview(x, Math.max(0, x.media!.findIndex(i => chat.urls[i.id]))))}>{tr('View')}</button>{/if}
      {#if missing.length && directWorks()}<button class="lg-pill" data-f onclick={then(x => x.media?.forEach(i => { if (!chat.urls[i.id]) load(x, i) }))}>{tr('Load files')}</button>{/if}
      {#if loading.length}<button class="lg-pill" data-f onclick={then(x => x.media?.forEach(i => { if (chat.states[i.id]?.phase === 'loading') pause(i) }))}>{tr('Pause loading')}</button>{/if}
      {#if m.fx || m.sticker}<button class="lg-pill" data-f onclick={then(onreplay)}>{tr('Play again')}</button>{/if}
      <button class="lg-pill" data-f onclick={then(x => deleteSoon(x, false))}>{tr('Delete for me')}</button>
      {#if m.mine}<button class="lg-pill" data-f onclick={then(x => deleteSoon(x, true))}>{tr('Delete for everyone')}</button>{/if}
      {#if !m.mine}<button class="lg-pill quiet" data-f onclick={then(onreport)}>{tr('Report')}</button>{/if}
      <button class="lg-pill quiet" data-f onclick={onclose}>{tr('Cancel')}</button>
    </div>
  </div>
</div>

<style>
  .scrim { z-index: 80; }
  .sheet { width: min(640px, 94%); max-height: 94%; overflow-y: auto; padding: 28px 30px; display: flex; flex-direction: column; gap: 18px; }
  .row { display: flex; gap: 10px; justify-content: space-between; flex-wrap: wrap; }
  .rx { width: 82px; display: grid; place-items: center; }
  .rx[aria-pressed='true'] { background: color-mix(in srgb, var(--ac) 45%, transparent); }
  .col { display: flex; flex-direction: column; gap: 10px; }
</style>
