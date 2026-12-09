<script lang="ts">
  import Art from './Art.svelte'
  import Icon from './Icon.svelte'
  import { captures, capture, setP, toast, profile } from './state.svelte'
  const list = $derived(captures())
  let view = $state<string | null>(null)
  const open = $derived(list.find(c => c.id === view))
  const when = (ts: number) => new Date(ts).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
  async function del(id: string) { await setP('caps', JSON.stringify(list.filter(c => c.id !== id))); view = null; toast('Deleted') }
</script>

<section class="pg scroll">
  <div class="bar"><button class="btn" data-f data-default onclick={() => capture('shot')}><Icon name="camera" size={24} />Take screenshot</button><button class="btn" data-f onclick={() => capture('clip')}><Icon name="play" size={24} />Save last 30 seconds</button></div>
  <div class="lead">Captures for {profile()?.name}. Each profile has its own gallery. Screenshots also work from the control center during a game.</div>
  {#if !list.length}<div class="lead">Nothing here yet.</div>{/if}
  <div class="gal">
    {#each list as c (c.id)}
      <button class="cap plain" data-f onclick={() => (view = c.id)}>
        <Art scene={c.scene} pal={c.pal} seed={c.seed} />
        <span class="cs"></span>
        {#if c.kind === 'clip'}<i class="k"><Icon name="play" size={18} /></i>{/if}
        <span class="ct">{c.title}<small>{when(c.ts)}</small></span>
      </button>
    {/each}
  </div>
</section>

{#if open}
  <div class="vw" data-ov>
    <div class="img"><Art scene={open.scene} pal={open.pal} seed={open.seed} full /></div>
    <div class="info glass"><b>{open.title}</b><span>{when(open.ts)}</span>
      <button class="btn sm" data-f data-default onclick={() => toast('Saved to Pictures/Obsydyn')}>Copy to Pictures</button>
      <button class="btn sm danger" data-f onclick={() => del(open.id)}>Delete</button>
      <button class="btn sm" data-f onclick={() => (view = null)}>Close</button></div>
  </div>
{/if}

<style>
  .gal { display: grid; grid-template-columns: repeat(4, 1fr); gap: 22px; padding: 10px 6px; }
  .cap { position: relative; aspect-ratio: 16 / 10; border-radius: 26px; overflow: hidden; border: 1px solid var(--line); text-align: left; }
  .cap:focus { transform: scale(1.05); box-shadow: 0 0 0 4px #fff, 0 30px 70px rgba(0, 0, 0, 0.6); z-index: 3; }
  .cs { position: absolute; inset: 0; background: linear-gradient(0deg, rgba(0, 0, 0, 0.85), transparent 60%); }
  .ct { position: absolute; left: 18px; right: 18px; bottom: 14px; font-size: 1.25rem; font-weight: 700; display: flex; flex-direction: column; gap: 3px; } .ct small { font-size: 0.9rem; color: var(--dim); font-weight: 500; }
  .k { position: absolute; top: 12px; right: 12px; width: 34px; height: 34px; border-radius: 50%; background: rgba(0, 0, 0, 0.5); display: grid; place-items: center; }
  .vw { position: absolute; inset: 0; z-index: 66; background: #05060a; }
  .img { position: absolute; inset: 0; }
  .info { position: absolute; left: 50%; bottom: 56px; transform: translateX(-50%); display: flex; align-items: center; gap: 18px; padding: 16px 26px; border-radius: 40px; font-size: 1.1875rem; }
  .info span { color: var(--dim); }
</style>
