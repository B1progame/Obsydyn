<script lang="ts">
  // The first real step: Obsydyn says which language the PC speaks (in that language) and asks to keep it
  // or choose another. Choosing switches the whole guide at once and is saved like Settings does.
  import { LANGS, setLanguage } from './lang.svelte'
  import Icon from './Icon.svelte'
  import { app, setG } from './state.svelte'
  import { focusFirst } from './nav'
  import { t } from './i18n'
  import { lc, detect } from './setup/copy'
  import { untrack } from 'svelte'

  let { pick = $bindable(false), hasBack = false, onnext, onback, onskip }: { pick?: boolean; hasBack?: boolean; onnext: () => void; onback: () => void; onskip: () => void } = $props()

  const det = detect(LANGS)
  const own = (c: string) => LANGS.find(l => l[0] === c)?.[1] ?? c
  const L = (k: Parameters<typeof lc>[1], name = '') => lc(app.lang, k, name)
  // the sentence says what was found while the app still speaks it; after a change it says what was chosen
  const mode = $derived(app.lang !== det.code ? 'chosen' : det.supported ? 'detected' : 'unsupported')

  async function choose(code: string) {
    await setG('lang', code); await setLanguage(code); app.lang = code
    pick = false
  }
  // each view puts the pad on its own main button (the current language in the list)
  $effect(() => { pick; const t = setTimeout(() => untrack(() => focusFirst('[data-default]')), 90); return () => clearTimeout(t) })
</script>

<section class="lg" class:pick>
  {#key pick}
    <div class="in">
      <div class="ico"><Icon name="globe" size={36} /></div>
      {#if !pick}
        <h1 class="h1">{mode === 'detected' ? L('detected', det.name) : mode === 'unsupported' ? L('unsupported', det.name) : L('chosen', own(app.lang))}</h1>
        <p class="lead">{mode === 'detected' ? L('keepLead') : mode === 'unsupported' ? L('unsupLead') : L('chosenLead')}</p>
        <div class="acts">
          <button class="btn primary" data-f data-default onclick={onnext}>{mode === 'chosen' ? L('cont') : L('keep', own(app.lang))}<Icon name="right" size={22} /></button>
          <button class="btn" data-f onclick={() => (pick = true)}>{L('other')}</button>
        </div>
        <div class="sub">
          {#if hasBack}<button class="qb" data-f onclick={onback}><Icon name="left" size={20} />{t('back')}</button>{/if}
          <button class="qb" data-f onclick={onskip}>{t('skip')}</button>
        </div>
      {:else}
        <h1 class="h1 sm">{L('pick')}</h1>
        <div class="grid">
          {#each LANGS as [code, name]}
            <button class="tile" class:on={code === app.lang} data-f data-default={code === app.lang ? '' : undefined} onclick={() => choose(code)}>
              <span class="nm">{name}</span>
              {#if code === app.lang}<span class="ck"><Icon name="check" size={22} /></span>{/if}
            </button>
          {/each}
        </div>
        <div class="sub"><button class="qb" data-f onclick={() => (pick = false)}><Icon name="left" size={20} />{t('back')}</button></div>
      {/if}
    </div>
  {/key}
</section>

<style>
  .lg { position: absolute; inset: 150px 0 110px; display: grid; place-items: center; }
  .in { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 26px; width: 1360px; animation: lg-in 0.6s var(--ease); }
  .ico { width: 84px; height: 84px; border-radius: 50%; display: grid; place-items: center; color: var(--ac); border: 1px solid var(--line); background: rgba(255, 255, 255, 0.04); }
  .h1 { font-size: 3.75rem; max-width: 1180px; line-height: 1.1; text-wrap: balance; }
  .h1.sm { font-size: 3rem; }
  .lead { font-size: 1.5rem; line-height: 1.5; color: var(--dim); max-width: 860px; text-wrap: balance; margin: 0; }
  .acts { display: flex; gap: 16px; margin-top: 14px; }
  .sub { display: flex; gap: 8px; }
  .qb { display: inline-flex; align-items: center; gap: 10px; height: 56px; padding: 0 26px; border-radius: 28px; font-size: 1.1875rem; font-weight: 600; color: var(--dim); white-space: nowrap; }
  .qb:focus { background: #fff; color: #0a0c14; }
  .grid { display: grid; grid-template-columns: repeat(4, 306px); gap: 18px; margin: 14px 0 10px; }
  .tile { position: relative; height: 128px; border-radius: 30px; display: flex; align-items: center; padding: 0 30px; text-align: left; background: rgba(255, 255, 255, 0.06); border: 1px solid var(--line); }
  .tile.on { background: rgba(255, 255, 255, 0.12); border-color: rgba(255, 255, 255, 0.34); }
  .tile:focus { background: #fff; color: #0a0c14; transform: scale(1.05); border-color: transparent; }
  .nm { font-size: 1.875rem; font-weight: 650; letter-spacing: -0.01em; }
  .ck { position: absolute; right: 24px; top: 24px; width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center; background: var(--ac); color: #0a0c14; }
  @keyframes lg-in { from { opacity: 0; transform: translateY(18px); } }
  @media (prefers-reduced-motion: reduce) { .in { animation: none; } }
</style>
