<script lang="ts">
  // The sheet "Use this account?" (litelogin.svelte.ts).
  import { app, pid, closeOv } from './state.svelte'
  import { lite, chooseAccount, chooseFor, another, notNow } from './litelogin.svelte'
  import { tr, tf, raw } from './lang.svelte'
  import { backHandlers, focusFirst } from './nav'

  const f = $derived(lite.found)
  const people = $derived(app.profiles.filter(p => p.kind.kind !== 'guest'))
  // back while Lite is asking closes the sheet; without a yes there nothing happens
  const back = () => { if (lite.step === 'profile') lite.step = 'ask'; else if (lite.step === 'wait') closeOv('litelogin'); else notNow() }
  $effect(() => { backHandlers.litelogin = back; return () => { delete backHandlers.litelogin } })
  $effect(() => { lite.step; const t = setTimeout(() => focusFirst(), 60); return () => clearTimeout(t) })
</script>

{#if f}
  <div class="ll" data-ov role="dialog" aria-modal="true" aria-labelledby="ll-title">
    <div class="lg-title" id="ll-title">
      {#if lite.step === 'profile'}{tr('Which profile does this account belong to?')}
      {:else if lite.step === 'wait'}{tr('Confirm in Obsydyn Lite')}
      {:else}{tr('Use this account?')}{/if}
    </div>

    <div class="card lg-inset">
      {#if f.picture}<img src={f.picture} alt="" />{:else}<span class="letter" aria-hidden="true" data-raw>{[...(f.name || f.username)][0]?.toUpperCase()}</span>{/if}
      <span class="tx"><b data-raw>{f.name}</b><small data-raw>{f.username}</small></span>
    </div>

    {#if lite.step === 'wait'}
      <p>{tr('Obsydyn Lite asks you now. Check that it shows the same code.')}</p>
      <p class="code" data-raw>{lite.code}</p>
      <div class="row"><button class="lg-pill quiet" data-f data-default onclick={back}>{tr('Cancel')}</button></div>
    {:else if lite.step === 'profile'}
      <div class="row">
        {#each people as p (p.id)}
          <button class="lg-pill" class:pri={p.id === pid()} data-f data-default={p.id === pid() ? '' : undefined} disabled={lite.busy} onclick={() => chooseFor(p.id!)}><span data-raw>{p.name}</span></button>
        {/each}
      </div>
      <p class="muted">{tr('For another profile you sign in to that profile first.')}</p>
      {#if lite.note}<p class="err" role="alert">{lite.note}</p>{/if}
      <div class="row"><button class="lg-pill sm quiet" data-f onclick={back}>{tr('Back')}</button></div>
    {:else}
      <p class="muted">{tr('Obsydyn Lite on this PC is signed in with it.')}</p>
      <p class="muted small">{tf('Server: {0}', raw(f.server.replace(/^https?:\/\//, '')))}</p>
      {#if f.matches === 'none'}<p class="muted small">{tr('This also becomes the server of Obsydyn.')}</p>{/if}
      {#if lite.note}<p class="err" role="alert">{lite.note}</p>{/if}
      <div class="row">
        <button class="lg-pill pri" data-f data-default disabled={lite.busy} onclick={chooseAccount}>{tr('Use this account')}</button>
        <button class="lg-pill" data-f onclick={another}>{tr('Use another account')}</button>
        <button class="lg-pill quiet" data-f onclick={notNow}>{tr('Not now')}</button>
      </div>
    {/if}
  </div>
{/if}

<style>
  .ll { position: absolute; inset: 0; z-index: 95; overflow: auto; background: var(--lg-sheet-bg); backdrop-filter: var(--lg-sheet-blur); display: flex; flex-direction: column; align-items: center; justify-content: safe center; gap: 1rem; padding: 2rem; text-align: center; animation: in 0.35s var(--ease); }
  .card { display: flex; align-items: center; gap: 1rem; padding: 1rem 1.6rem 1rem 1rem; border-radius: 1.4rem; text-align: left; max-width: 100%; }
  img, .letter { width: 4.5rem; height: 4.5rem; border-radius: 50%; flex: none; object-fit: cover; }
  .letter { display: grid; place-items: center; font-size: 2rem; font-weight: 600; background: var(--accent, #6b7cff); color: #fff; }
  .tx { display: flex; flex-direction: column; min-width: 0; overflow-wrap: anywhere; }
  .tx b { font-size: 1.35rem; }
  .tx small, .muted { opacity: 0.72; }
  .small { font-size: 0.85em; margin-top: -0.6rem; }
  p { margin: 0; max-width: 34rem; }
  .row { display: flex; flex-wrap: wrap; justify-content: center; gap: 0.7rem; }
  .code { font-size: 2.4rem; font-weight: 600; letter-spacing: 0.14em; font-variant-numeric: tabular-nums; }
  .err { color: var(--danger, #ff8a8a); }
  @keyframes in { from { opacity: 0; } }
</style>
