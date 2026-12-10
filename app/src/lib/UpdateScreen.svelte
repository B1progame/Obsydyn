<script lang="ts">
  // The update, without an installer window: Obsydyn shows its own screen while the new version
  // downloads and installs in the background, and greets you with the same screen when it is back.
  import { app } from './state.svelte'
  import { api } from './api'
  let { mode, ondone }: { mode: 'out' | 'back'; ondone?: () => void } = $props()
  let pct = $state(0)
  let ver = $state('')
  let leaving = $state(false)

  $effect(() => {
    if (mode !== 'out') return
    let un = () => {}
    api.onUpdProgress(p => (pct = p)).then(u => (un = u))
    return () => un()
  })
  $effect(() => {
    if (mode !== 'back') return
    api.appVersion().then(v => (ver = v)).catch(() => {})
    const a = setTimeout(() => (leaving = true), 2400)
    const b = setTimeout(() => ondone?.(), 3200)
    return () => { clearTimeout(a); clearTimeout(b) }
  })
  const text = $derived(mode === 'back' ? 'Obsydyn is up to date' : pct >= 1 ? 'Installing' : 'Updating Obsydyn')
  const sub = $derived(mode === 'back' ? (ver ? 'Version ' + ver : '') : pct >= 1 ? 'Obsydyn is back in a moment.' : app.updRel ? 'Version ' + app.updRel.version : '')
</script>

<div class="us" class:leaving data-ov>
  <div class="glow"></div>
  <div class="mid">
    <img class="logo" src="/icon.png" alt="" draggable="false" />
    <div class="h1">{text}</div>
    <div class="sub">{sub}</div>
    {#if mode === 'out'}
      <div class="bar" class:busy={pct >= 1}><i style:width="{Math.round(pct * 100)}%"></i></div>
    {/if}
  </div>
</div>

<style>
  .us { position: absolute; inset: 0; z-index: 200; background: #05060b; display: grid; place-items: center; animation: in 0.6s var(--ease); transition: opacity 0.8s ease; }
  .us.leaving { opacity: 0; }
  @keyframes in { from { opacity: 0; } }
  .glow { position: absolute; width: 1100px; height: 1100px; border-radius: 50%; background: radial-gradient(circle, rgba(122, 108, 255, 0.28), rgba(46, 168, 255, 0.08) 45%, transparent 70%); animation: breathe 5s ease-in-out infinite; }
  @keyframes breathe { 50% { transform: scale(1.12); opacity: 0.7; } }
  .mid { position: relative; display: flex; flex-direction: column; align-items: center; gap: 18px; }
  .logo { width: 150px; height: 150px; border-radius: 38px; box-shadow: 0 30px 80px rgba(0, 0, 0, 0.6); margin-bottom: 18px; animation: float 4s ease-in-out infinite; }
  @keyframes float { 50% { transform: translateY(-8px); } }
  .h1 { font-size: 3rem; }
  .sub { font-size: 1.375rem; color: var(--dim); min-height: 1.6em; }
  .bar { width: 520px; height: 8px; border-radius: 4px; background: rgba(255, 255, 255, 0.1); overflow: hidden; margin-top: 18px; position: relative; }
  .bar i { display: block; height: 100%; border-radius: inherit; background: linear-gradient(90deg, #8b7bff, #4fb6ff); transition: width 0.3s ease; }
  .bar.busy i { width: 40% !important; position: absolute; animation: slide 1.3s ease-in-out infinite; }
  @keyframes slide { from { left: -40%; } to { left: 100%; } }
</style>
