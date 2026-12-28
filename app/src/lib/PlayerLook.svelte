<script lang="ts">
  // "Colour and look": the signed-in player's picture, colour and theme. Everything applies at once, and the
  // colour also shows on the "Who is playing" card and on the phone.
  import Icon from './Icon.svelte'
  import Avatar from './Avatar.svelte'
  import AvatarPicker from './AvatarPicker.svelte'
  import { app, closeOv, profile, pid, pv, gs, setP, setG, toast } from './state.svelte'
  import { api } from './api'
  import { backHandlers } from './nav'
  import { tr, raw } from './lang.svelte'
  import { THEMES, THEME_IDS, activeTheme, accentColor, type ThemeId } from './theme'
  import { PLAYER_COLORS, playerColor } from './playerlook'

  const me = $derived(profile())
  const chosen = $derived(pv('accent', 'theme') === 'custom' ? accentColor() : '')
  let picking = $state(false)

  async function setColor(hex: string) {
    const id = pid()
    if (hex) { await setP('accent', 'custom'); await setP('accent_hex', hex) } else await setP('accent', 'theme')
    await api.playerColorSet(id, hex).catch(e => toast(String(e)))
    app.g['pcolor:' + id] = hex
  }
  async function setTheme(t: ThemeId) {
    await setP('auto_season', 'false')
    await setP('theme', t)
  }
  $effect(() => { backHandlers.playerlook = () => (picking ? (picking = false) : closeOv('playerlook')); return () => { delete backHandlers.playerlook } })
</script>

<div class="pl" data-ov role="dialog" aria-modal="true" aria-label={tr('Colour and look')}>
  <div class="head">
    <span class="av" style:--pc={playerColor(me?.id) || 'var(--ac)'}><Avatar id={me?.id} name={me?.name ?? ''} /></span>
    <div class="lg-title">{raw(me?.name ?? '')}</div>
    <div class="sub">{tr('Your picture, colour and theme. They follow you when you sign in, here and on your phone.')}</div>
  </div>

  <section>
    <div class="lbl">{tr('Colour')}</div>
    <div class="swatches" role="group" aria-label={tr('Colour')}>
      <button class="swc theme" class:on={!chosen} data-f data-default={!chosen ? '' : undefined} aria-label={tr('Theme colour')} aria-pressed={!chosen} onclick={() => setColor('')}><Icon name="palette" size={22} sw={1.5} /></button>
      {#each PLAYER_COLORS as c}
        <button class="swc" class:on={chosen.toLowerCase() === c} data-f data-default={chosen.toLowerCase() === c ? '' : undefined} style:background={c} aria-label={c} aria-pressed={chosen.toLowerCase() === c} onclick={() => setColor(c)}>{#if chosen.toLowerCase() === c}<Icon name="check" size={22} sw={2.4} />{/if}</button>
      {/each}
    </div>
  </section>

  <section>
    <div class="lbl">{tr('Theme')}</div>
    <div class="themes" role="group" aria-label={tr('Theme')}>
      {#each THEME_IDS as t}
        <button class="th lg-inset quiet" class:on={activeTheme() === t && pv('auto_season', 'false') !== 'true'} data-f aria-pressed={activeTheme() === t} onclick={() => setTheme(t)}>
          <i style:background="linear-gradient(135deg, {THEMES[t].pal[1]}, {THEMES[t].pal[2]} 70%, {THEMES[t].pal[3]})"></i>
          <span>{THEMES[t].name}</span>
        </button>
      {/each}
    </div>
  </section>

  <div class="acts">
    <button class="lg-pill" data-f onclick={() => (picking = true)}><Icon name="image" size={24} />{tr('Change picture')}</button>
    <button class="lg-pill pri" data-f onclick={() => closeOv('playerlook')}><Icon name="check" size={24} />{tr('Done')}</button>
  </div>
</div>

{#if picking}
  <AvatarPicker value={gs('avatar:' + me?.id, '')} oncancel={() => (picking = false)} onpick={async v => { picking = false; if (me) { await setG('avatar:' + me.id, v); toast('Picture saved') } }} />
{/if}

<style>
  .pl { position: absolute; inset: 0; z-index: 71; background: var(--lg-sheet-bg); backdrop-filter: var(--lg-sheet-blur); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 34px; padding: 0 96px; animation: in 0.4s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .head { display: flex; flex-direction: column; align-items: center; gap: 12px; text-align: center; }
  .av { position: relative; width: 132px; height: 132px; border-radius: 50%; display: grid; place-items: center; font-size: 3.4rem; font-weight: 750; color: #0a0c14; box-shadow: 0 0 0 4px var(--pc), 0 18px 40px -10px color-mix(in srgb, var(--pc) 55%, transparent); transition: box-shadow 0.4s; }
  .lg-title { font-size: 2.4rem; }
  .sub { font-size: 1.2rem; max-width: 640px; line-height: 1.4; color: var(--lg-sub); text-wrap: balance; }
  section { display: flex; flex-direction: column; align-items: center; gap: 14px; }
  .lbl { font-size: 1rem; font-weight: 650; letter-spacing: 0.04em; text-transform: uppercase; color: var(--lg-sub); }
  .swatches { display: flex; gap: 14px; flex-wrap: wrap; justify-content: center; max-width: 1000px; padding: 8px; }
  .swc { width: 58px; height: 58px; border-radius: 50%; border: 3px solid rgba(255, 255, 255, 0.14); display: grid; place-items: center; color: #0a0c14; transition: transform 0.25s var(--spring), border-color 0.25s; }
  .swc.theme { background: rgba(255, 255, 255, 0.08); color: var(--ink); }
  .swc:focus { transform: scale(1.16); border-color: #fff; }
  .swc.on { border-color: #fff; }
  .themes { display: flex; gap: 14px; flex-wrap: wrap; justify-content: center; max-width: 1100px; padding: 8px; }
  .th { display: flex; align-items: center; gap: 12px; height: 64px; padding: 0 22px 0 14px; border-radius: 32px; font-size: 1.1rem; font-weight: 620; }
  .th i { width: 38px; height: 38px; border-radius: 50%; display: block; box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.35); }
  .th.on:not(:focus) { box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.3), 0 0 0 2.5px color-mix(in srgb, var(--ac) 80%, #fff); }
  .acts { display: flex; gap: 14px; flex-wrap: wrap; justify-content: center; }
  @media (prefers-reduced-motion: reduce) { .pl { animation: none; } }
</style>
