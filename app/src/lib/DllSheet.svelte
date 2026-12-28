<script lang="ts">
  // DLL overrides for one game (Linux): the common mod case, where a mod loader's own file next to the game
  // (dinput8, version, winmm, dxgi) must load before Wine's. Becomes WINEDLLOVERRIDES="name=n,b" (native, then
  // builtin), the way Wine documents it. Names are checked: letters, digits, _ and - only.
  import Icon from './Icon.svelte'
  import Row from './Row.svelte'
  import AskText from './AskText.svelte'
  import { tr } from './lang.svelte'
  import { toast } from './state.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { tk, COMMON_DLLS, dllNames, protonOf, saveProton, closeDlls } from './tricksui.svelte'

  const g = $derived(tk.game!)
  let names = $state<string[]>([])
  let adding = $state(false)
  $effect(() => { names = dllNames(protonOf(g.id).dll); setTimeout(() => focusFirst(), 60) })
  $effect(() => { backHandlers.dlls = () => (adding ? (adding = false) : closeDlls()); return () => { delete backHandlers.dlls } })
  const other = $derived(names.filter(n => !COMMON_DLLS.some(c => c.id === n)))
  async function set(next: string[]) { names = next; await saveProton(g.id, { dll: next.join(' ') }) }
  const flip = (id: string, on: boolean) => set(on ? [...names.filter(n => n !== id), id] : names.filter(n => n !== id))
  function add(text: string) {
    const l = dllNames(text)
    if (!l.length) { toast('A DLL name may only hold letters, digits, _ and -'); return }
    set([...names, ...l.filter(n => !names.includes(n))])
  }
</script>

<div class="dl lg-scrim">
  <div class="panel lg" data-ov role="dialog" aria-modal="true" aria-label={tr('DLL overrides')}>
    <header><span class="lg-orb"><Icon name="wrench" size={28} /></span>
      <div><div class="lg-cap cg">{g.title}</div><div class="lg-title">{tr('DLL overrides')}</div>
        <div class="lg-sub">{tr('A chosen DLL loads the game\'s own copy first, then Wine\'s. Mod loaders ask for this.')}</div></div></header>
    <div class="list">
      {#each COMMON_DLLS as c (c.id)}<Row label={c.name} desc={c.help} kind="toggle" on={names.includes(c.id)} onchange={v => flip(c.id, !!v)} />{/each}
      {#each other as n (n)}<Row label={n} desc="Your own entry" kind="toggle" on={true} onchange={() => flip(n, false)} />{/each}
      <Row label="Add another DLL" desc="The name without .dll, for example d3d9" kind="button" value="Add" onclick={() => (adding = true)} />
    </div>
    <div class="acts"><button class="lg-pill pri" data-f data-default onclick={closeDlls}><Icon name="check" size={26} />{tr('Done')}</button></div>
  </div>
</div>
{#if adding}<AskText title="Add another DLL" desc="The name without .dll. Only letters, digits, _ and - are allowed." value="" saveLabel="Add" onsave={add} onclose={() => (adding = false)} />{/if}

<style>
  .dl { z-index: 76; }
  .panel { width: 1000px; max-width: calc(1920px - 64px); box-sizing: border-box; padding: 36px 44px; display: flex; flex-direction: column; gap: 16px; }
  header { display: flex; align-items: center; gap: 22px; }
  .cg { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 760px; }
  .list { display: flex; flex-direction: column; gap: 10px; padding: 4px; max-height: 560px; overflow-y: auto; }
  .acts { display: flex; gap: 12px; }
  /* shared panel rhythm: a quiet header rule, one clear primary, calmer secondary */
  header { padding-bottom: 22px; border-bottom: 1px solid rgba(255, 255, 255, 0.09); margin-bottom: 2px; }
  header :global(.lg-orb) { --s: 84px; flex: none; }
  .acts { padding-top: 22px; margin-top: 4px; border-top: 1px solid rgba(255, 255, 255, 0.09); }
  .acts :global(.lg-pill.pri) { height: 64px; padding: 0 34px; font-size: 1.1875rem; }
  .acts :global(.lg-pill.sm:not(.pri)) { height: 54px; padding: 0 24px; font-size: 1.0625rem; }
</style>
