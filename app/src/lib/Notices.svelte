<script lang="ts">
  // Full cards: controller lost, game crashed, sign-in expired.
  import Icon from './Icon.svelte'
  import Art from './Art.svelte'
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

<div class="nt" data-ov>
  <div class="card glass">
    {#if kind === 'padoff'}
      <span class="ic"><Icon name="pad" size={44} /></span>
      <div class="h2">Controller disconnected</div>
      <div class="muted">The game is paused. Turn your controller back on, or connect another one.</div>
      <div class="acts"><button class="btn primary" data-f data-default onclick={() => closeOv('padoff')}>Continue with keyboard</button></div>
    {:else if kind === 'crash'}
      <span class="ic warnc"><Icon name="x" size={44} /></span>
      <div class="h2">{app.crash?.title} stopped</div>
      <div class="muted">It closed a few seconds after starting. Your saves are safe, the backup from before this start is kept.</div>
      <div class="acts">
        <button class="btn primary" data-f data-default onclick={() => { closeOv('crash'); if (g) playGame(g) }}><Icon name="refresh" size={24} />Try again</button>
        <button class="btn" data-f onclick={() => toast('Log: Obsydyn/logs/' + (app.crash?.id.replace(/[:/]/g, '-') ?? 'game') + '.log')}>View log</button>
        <button class="btn" data-f onclick={() => closeOv('crash')}>Close</button>
      </div>
    {:else}
      <span class="ic"><Icon name="key" size={44} /></span>
      <div class="h2">Sign in to {svc} again</div>
      <div class="muted">Your login expired. On your phone, open the address below and enter this code.</div>
      <div class="code">{code}</div>
      <div class="muted small">{svc.toLowerCase().replace(/\W/g, '')}.com/activate</div>
      <div class="acts"><button class="btn primary" data-f data-default onclick={() => { closeOv('signin'); toast('Waiting for ' + svc + ' to confirm…') }}>I entered the code</button><button class="btn" data-f onclick={() => closeOv('signin')}>Later</button></div>
    {/if}
  </div>
</div>

<style>
  .nt { position: absolute; inset: 0; z-index: 88; background: rgba(4, 5, 9, 0.72); backdrop-filter: blur(30px); display: grid; place-items: center; }
  .card { width: 860px; border-radius: 48px; padding: 52px 56px; display: flex; flex-direction: column; align-items: center; gap: 18px; text-align: center; }
  .ic { width: 96px; height: 96px; border-radius: 30px; display: grid; place-items: center; background: color-mix(in srgb, var(--ac) 30%, transparent); }
  .warnc { background: rgba(255, 90, 90, 0.3); }
  .muted { font-size: 1.3125rem; max-width: 640px; line-height: 1.45; } .small { font-size: 1.0625rem; }
  .code { font-size: 4rem; font-weight: 800; letter-spacing: 0.14em; padding: 10px 34px; border-radius: 28px; background: rgba(255, 255, 255, 0.1); margin: 8px 0; }
  .acts { display: flex; gap: 14px; margin-top: 12px; }
</style>
