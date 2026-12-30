<script lang="ts">
  // Full cards: controller lost, game crashed, sign-in expired.
  import Icon from './Icon.svelte'
  import Sheet from './Sheet.svelte'
  import { app, closeOv, openOv, byId, playGame, playOtherWay, toast, setP } from './state.svelte'
  import { backHandlers } from './nav'
  import { tf, tr, raw } from './lang.svelte'
  import { getPads } from './padsrc.svelte'
  import { api, type StartInfo } from './api'
  let { kind }: { kind: 'padoff' | 'crash' | 'signin' | 'btmode' } = $props()
  const g = $derived(app.crash ? byId(app.crash.id) : undefined)
  const names: Record<string, string> = { epic: 'Epic', steam: 'Steam', gog: 'GOG Galaxy', xbox: 'Xbox app', ea: 'EA app', ubisoft: 'Ubisoft Connect' }
  const storeWord = (s?: string) => names[(s ?? '').toLowerCase()] ?? 'The launcher'
  const launcherWord = (s?: string) => ({ epic: 'Epic Games Launcher', steam: 'Steam window', gog: 'GOG Galaxy window', xbox: 'Xbox app', ea: 'EA app', ubisoft: 'Ubisoft Connect window' } as Record<string, string>)[(s ?? '').toLowerCase()] ?? 'game launcher'
  // what the last start printed (umu, Proton, Wine), and what that means
  let info = $state<StartInfo | null>(null)
  $effect(() => { const id = app.crash?.id; info = null; if (kind === 'crash' && id) api.startLog(id).then(v => { if (app.crash?.id === id) info = v }).catch(() => {}) })
  const STORES = ['epic', 'steam', 'gog', 'xbox', 'ea', 'ubisoft']
  const reason = $derived(info?.why ? tr(info.why) : app.crash?.notStarted ? (STORES.includes((app.crash.store ?? '').toLowerCase()) && !info?.run ? tf('{0} was asked to start it; check the {1}.', storeWord(app.crash.store), launcherWord(app.crash.store)) : tr('Proton or Wine ended before the game opened. The last lines are under Details.')) : tr('It closed a few seconds after starting. Your saves are safe; the backup from before this start is kept.'))
  const code = 'KR7-4PQ2'
  const svc = $derived(app.signin || 'Epic Games')
  $effect(() => { backHandlers[kind] = () => closeOv(kind); return () => { delete backHandlers[kind] } })
  // the game has ended meanwhile: there is nothing left to go on with
  $effect(() => { if (kind === 'padoff' && !app.running.length) { app.padOff = false; closeOv('padoff') } })
  $effect(() => {
    if (kind !== 'padoff') return
    // a pad of either source: the web view's event or the native reader's 'obs-pads'
    const on = () => setTimeout(() => { if (!getPads().length) return; app.padOff = false; closeOv('padoff'); toast('Controller back. Game resumed.') }, 30)
    window.addEventListener('gamepadconnected', on); window.addEventListener('obs-pads', on)
    return () => { window.removeEventListener('gamepadconnected', on); window.removeEventListener('obs-pads', on) }
  })
</script>

{#if kind === 'btmode'}
  <Sheet eyebrow="Controller" title="Your PlayStation controller is connected over Bluetooth" sub="Everything gives you light color, rumble, motion and touchpad; Obsydyn then passes your input to games through a virtual controller. Only buttons leaves the controller alone. You can change this in Settings." z={88}>
    {#snippet mark()}<Icon name="pad" size={54} />{/snippet}
    {#snippet actions()}
      <button class="lg-pill" data-f data-default onclick={() => { setP('bt_mode', 'buttons'); closeOv('btmode') }}>Only buttons</button>
      <button class="lg-pill pri" data-f onclick={() => { setP('bt_mode', 'everything'); closeOv('btmode') }}>Everything</button>
    {/snippet}
  </Sheet>
{:else if kind === 'padoff'}
  <Sheet eyebrow="Game paused" title="Controller disconnected" sub="Turn your controller back on, or connect another one. The game goes on as soon as it is back." z={88}>
    {#snippet mark()}<Icon name="pad" size={54} />{/snippet}
    <div class="live lg-inset" role="status" aria-live="polite">
      <span class="pulse"></span>
      <span class="lt">{getPads().length ? 'Controller found' : 'Waiting for a controller'}<small>Press any button on it to wake it. Bluetooth controllers reconnect on their own.</small></span>
      <Icon name="pad" size={44} />
    </div>
    {#snippet actions()}
      <button class="lg-pill pri" data-f data-default onclick={() => closeOv('padoff')}>Continue with keyboard</button>
      <button class="lg-pill" data-f onclick={() => { closeOv('padoff'); openOv('bluetooth') }}><Icon name="bluetooth" size={24} />Connect over Bluetooth</button>
    {/snippet}
  </Sheet>
{:else if kind === 'crash'}
  <Sheet tone="warn" eyebrow={app.crash?.notStarted ? 'Game did not start' : 'Game stopped'} title={app.crash?.notStarted ? tf('{0} did not start', app.crash.title) : tf('{0} stopped', app.crash?.title ? raw(app.crash.title) : tr('The game'))} sub={reason} z={88}>
    {#snippet mark()}<Icon name="x" size={54} />{/snippet}
    <details class="more lg-inset">
      <summary data-f><Icon name="book" size={22} />Details<Icon name="down" size={20} /></summary>
      <p>{info?.run ? tr('What umu, Proton or Wine said last') : tr('The start command')}</p>
      <pre class="run" data-f>{info?.run || (info?.log ? raw([info.log.program, ...info.log.args].join(' ')) : tr('Nothing was recorded.'))}</pre>
    </details>
    {#snippet actions()}
      <button class="lg-pill pri" data-f data-default onclick={() => { closeOv('crash'); if (g) playGame(g) }}><Icon name="refresh" size={24} />Try again</button>
      {#if g?.source === 'steam' && app.crash?.direct}<button class="lg-pill" data-f onclick={() => { closeOv('crash'); if (g) playOtherWay(g, 'with') }}>{tr('With Steam')}</button>
      {:else if g?.source === 'steam'}<button class="lg-pill" data-f onclick={() => { closeOv('crash'); if (g) playOtherWay(g, 'without') }}>{tr('Without Steam')}</button>{/if}
      <button class="lg-pill" data-f onclick={() => closeOv('crash')}>Close</button>
    {/snippet}
  </Sheet>
{:else}
  <Sheet eyebrow="Sign-in expired" title="Sign in to {svc} again" sub="On your phone, open the address below and enter this code." foot="{svc.toLowerCase().replace(/\W/g, '')}.com/activate" z={88}>
    {#snippet mark()}<Icon name="key" size={54} />{/snippet}
    <div class="code lg-field lg-num">{code}</div>
    {#snippet actions()}
      <button class="lg-pill pri" data-f data-default onclick={() => { closeOv('signin'); toast('Waiting for ' + svc + ' to confirm…') }}>I entered the code</button>
      <button class="lg-pill" data-f onclick={() => closeOv('signin')}>Later</button>
    {/snippet}
  </Sheet>
{/if}

<style>
  .run { max-height: 260px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; font: 0.8125rem/1.5 ui-monospace, Consolas, monospace; user-select: text; margin: 6px 0 0; }
  .live { display: flex; align-items: center; gap: 20px; padding: 20px 26px; border-radius: 28px; color: var(--dim); }
  .lt { flex: 1; display: flex; flex-direction: column; gap: 4px; font-size: 1.375rem; font-weight: 680; color: var(--ink); }
  .lt small { font-size: 1.0625rem; font-weight: 500; color: var(--dim); line-height: 1.4; }
  .pulse { width: 14px; height: 14px; border-radius: 50%; background: var(--ac); box-shadow: 0 0 0 0 color-mix(in srgb, var(--ac) 60%, transparent); animation: pl 1.8s ease-out infinite; flex: none; }
  @keyframes pl { to { box-shadow: 0 0 0 16px transparent; } }
  @media (prefers-reduced-motion: reduce) { .pulse { animation: none; } }
  .more { border-radius: 24px; padding: 6px 22px; }
  .more summary { display: flex; align-items: center; gap: 12px; min-height: 56px; font-size: 1.1875rem; font-weight: 650; cursor: pointer; list-style: none; }
  .more summary :global(svg:last-child) { margin-left: auto; transition: transform 0.25s; }
  .more[open] summary :global(svg:last-child) { transform: rotate(180deg); }
  .more p { margin: 6px 0 4px; color: var(--dim); font-size: 1rem; }

  .code { font-size: 4rem; font-weight: 800; letter-spacing: 0.14em; justify-content: center; padding: 14px 34px; min-height: 0; border-radius: 40px; }
</style>
