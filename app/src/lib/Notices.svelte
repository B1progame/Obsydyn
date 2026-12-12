<script lang="ts">
  // Full cards: controller lost, game crashed, sign-in expired.
  import Icon from './Icon.svelte'
  import Sheet from './Sheet.svelte'
  import { app, closeOv, byId, playGame, toast } from './state.svelte'
  import { backHandlers } from './nav'
  let { kind }: { kind: 'padoff' | 'crash' | 'signin' } = $props()
  const g = $derived(app.crash ? byId(app.crash.id) : undefined)
  const code = 'KR7-4PQ2'
  const svc = $derived(app.signin || 'Epic Games')
  $effect(() => { backHandlers[kind] = () => closeOv(kind); return () => { delete backHandlers[kind] } })
  $effect(() => {
    if (kind !== 'padoff') return
    const on = () => { app.padOff = false; closeOv('padoff'); toast('Controller back. Game resumed.') }
    window.addEventListener('gamepadconnected', on)
    return () => window.removeEventListener('gamepadconnected', on)
  })
</script>

{#if kind === 'padoff'}
  <Sheet eyebrow="Game paused" title="Controller disconnected" sub="Turn your controller back on, or connect another one. The game goes on as soon as it is back." z={88}>
    {#snippet mark()}<Icon name="pad" size={54} />{/snippet}
    {#snippet actions()}<button class="btn primary" data-f data-default onclick={() => closeOv('padoff')}>Continue with keyboard</button>{/snippet}
  </Sheet>
{:else if kind === 'crash'}
  <Sheet tone="warn" eyebrow="Game stopped" title="{app.crash?.title ?? 'The game'} stopped" sub="It closed a few seconds after starting. Your saves are safe; the backup from before this start is kept." z={88}>
    {#snippet mark()}<Icon name="x" size={54} />{/snippet}
    {#snippet actions()}
      <button class="btn primary" data-f data-default onclick={() => { closeOv('crash'); if (g) playGame(g) }}><Icon name="refresh" size={24} />Try again</button>
      <button class="btn" data-f onclick={() => toast('Log: Obsydyn/logs/' + (app.crash?.id.replace(/[:/]/g, '-') ?? 'game') + '.log')}>View log</button>
      <button class="btn" data-f onclick={() => closeOv('crash')}>Close</button>
    {/snippet}
  </Sheet>
{:else}
  <Sheet eyebrow="Sign-in expired" title="Sign in to {svc} again" sub="On your phone, open the address below and enter this code." foot="{svc.toLowerCase().replace(/\W/g, '')}.com/activate" z={88}>
    {#snippet mark()}<Icon name="key" size={54} />{/snippet}
    <div class="code">{code}</div>
    {#snippet actions()}
      <button class="btn primary" data-f data-default onclick={() => { closeOv('signin'); toast('Waiting for ' + svc + ' to confirm…') }}>I entered the code</button>
      <button class="btn" data-f onclick={() => closeOv('signin')}>Later</button>
    {/snippet}
  </Sheet>
{/if}

<style>
  .code { font-size: 4rem; font-weight: 800; letter-spacing: 0.14em; text-align: center; padding: 14px 34px; border-radius: 28px; background: rgba(255, 255, 255, 0.08); border: 1px solid rgba(255, 255, 255, 0.1); }
</style>
