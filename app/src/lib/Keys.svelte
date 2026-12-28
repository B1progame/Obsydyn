<script lang="ts">
  import HintText from './HintText.svelte'
  // Universal on-screen keyboard for controllers. Hidden while a physical keyboard is in use,
  // which types into the same value. A chip brings it back for mouse or touch use.
  import Icon from './Icon.svelte'
  import Dictate from './Dictate.svelte'
  import PadBtn from './PadBtn.svelte'
  import { tr } from './lang.svelte'
  import { app } from './state.svelte'
  import { onMount } from 'svelte'
  import { api } from './api'
  import { phone, fieldOwner } from './phonepad.svelte'
  // `label` names the field on the phone; `phone` false keeps it off the phone; `secret` (keys, passwords) is
  // without the microphone. `y` false leaves [y] to the screen around it.
  let { value = $bindable(''), onenter, max = 40, label = '', phone: toPhone = true, secret = false, y = true }: { value?: string; onenter?: () => void; max?: number; label?: string; phone?: boolean; secret?: boolean; y?: boolean } = $props()

  // speech typing (Dictate.svelte): the key is there when this PC can do it and has a microphone
  let mic = $state(false)
  let talking = $state(false)
  let speech = $state<ReturnType<typeof Dictate>>()
  onMount(() => { if (!secret) api.dictateState().then(s => (mic = s.supported && s.mic)).catch(() => {}) })

  // The phone that holds the remote shows a text box for this field, fills it as it types and presses Enter.
  const me = ++fieldOwner.id
  $effect(() => { if (toPhone && phone.started) api.phoneField(true, label, value).catch(() => {}) })
  onMount(() => {
    if (!toPhone) return
    const h = (e: Event) => {
      if (fieldOwner.id !== me) return
      const d = (e as CustomEvent<{ v: string; submit: boolean }>).detail
      value = d.v.slice(0, max)
      if (d.submit) onenter?.()
    }
    window.addEventListener('obs-phone-field', h)
    return () => { window.removeEventListener('obs-phone-field', h); if (fieldOwner.id === me && phone.started) api.phoneField(false, '', '').catch(() => {}) }
  })

  const LAYERS: Record<string, string[]> = {
    abc: ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm'],
    sym: ['1234567890', '@#$%&*()-_', '!?.,:;"\'/+', '=<>[]{}~^|'],
  }
  // letters of the app's language that are not on the plain layout (none in English)
  const ACCENTS: Record<string, string> = { de: 'äöüß', fr: 'éèàçùê', es: 'ñáéíóú', it: 'àèéìòù', pt: 'ãõçáéê', 'pt-BR': 'ãõçáéê', pl: 'ąćęłńóśźż', nl: 'éëïó', tr: 'çğışöü' }
  const accents = $derived(ACCENTS[app.lang] ?? '')
  let layer = $state<'abc' | 'sym'>('abc')
  let shift = $state(false)
  let shown = $state(false)
  const visible = $derived(app.input === 'pad' || shown || talking)
  const rows = $derived(LAYERS[layer])
  const ch = (c: string) => (shift && layer === 'abc' && c !== 'ß' ? c.toUpperCase() : c)
  const add = (c: string) => { if (value.length < max) { value += ch(c); if (shift) shift = false } }
  const del = () => (value = value.slice(0, -1))

  // Enter after typing on a real keyboard saves, also while the focus still rests on the on-screen-keyboard button
  let typed = false
  onMount(() => {
    const h = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return // Ctrl+V arrives as a paste event
      if (talking) { speech?.key(e); return }
      if (e.key === 'Backspace') { typed = true; del(); e.stopPropagation(); e.preventDefault() }
      // Enter on a focused button (a search result) presses that button; anywhere else it is OK
      else if (e.key === 'Enter' && !(e.target as HTMLElement)?.closest?.('.kb') && (!(e.target instanceof HTMLButtonElement) || (typed && (e.target as HTMLElement).dataset.osk != null))) { onenter?.(); e.stopPropagation(); e.preventDefault() }
      else if (e.key.length === 1) { typed = true; if (value.length < max) value += e.key; e.stopPropagation(); e.preventDefault() }
    }
    // paste works too, for long codes like an API key
    const paste = (e: ClipboardEvent) => { const t = (e.clipboardData?.getData('text') ?? '').trim(); if (t) { value = (value + t).slice(0, max); e.preventDefault() } }
    window.addEventListener('paste', paste)
    const x = () => (talking ? speech?.press() : del())
    window.addEventListener('keydown', h, true)
    window.addEventListener('obs-pad-x', x)
    return () => { window.removeEventListener('paste', paste); window.removeEventListener('keydown', h, true); window.removeEventListener('obs-pad-x', x) }
  })
</script>

{#if visible}
  <!-- [y] on any key speaks; while speaking it is a press like any other -->
  <div class="kb lg-inset" onoptions={(e: Event) => { if (mic && (y || talking)) { e.stopPropagation(); if (talking) speech?.press(); else speech?.start() } }}>
    {#if mic}<Dictate bind:this={speech} bind:value bind:open={talking} {max} />{/if}
    {#if !talking}
    {#each rows as r}
      {#if r}<div class="r">{#each r.split('') as c}<button class="k lg-pill" data-f data-raw onclick={() => add(c)}>{ch(c)}</button>{/each}</div>{/if}
    {/each}
    <div class="r">
      <button class="k mod lg-pill" class:on={shift} data-f onclick={() => (shift = !shift)} aria-label="Shift"><Icon name="up" size={24} /></button>
      <button class="k mod lg-pill" data-f onclick={() => (layer = layer === 'abc' ? 'sym' : 'abc')}>{layer === 'abc' ? '123 #+' : 'ABC'}</button>
      {#each accents.split('') as c}<button class="k lg-pill" data-f data-raw onclick={() => add(c)}>{ch(c)}</button>{/each}
      <button class="k space lg-pill" data-f onclick={() => add(' ')}>space</button>
      {#if mic}<button class="k mod mic lg-pill" data-f data-mic onclick={() => speech?.start()} aria-label={tr('Speak')}><Icon name="mic" size={24} />{#if y && app.input === 'pad'}<span class="yk"><PadBtn k="y" size={18} /></span>{/if}</button>{/if}
      <button class="k mod lg-pill" data-f onclick={del} aria-label="Delete"><Icon name="left" size={24} /></button>
      <button class="k go lg-pill pri" data-f onclick={() => onenter?.()}>OK</button>
    </div>
    <div class="hint"><HintText text="[x] delete · [a] type · [b] back" />{#if mic && y} · <HintText text="[y] speak" />{/if}</div>
    {/if}
  </div>
{:else}
  <div class="tip">
    <span>Type with your keyboard.</span>
    <button data-osk class="lg-pill sm" data-f onclick={() => (shown = true)}>Show on-screen keyboard</button>
  </div>
{/if}

<style>
  .kb { display: flex; flex-direction: column; gap: 10px; align-items: center; padding: 22px 26px 16px; border-radius: 40px; }
  .r { display: flex; gap: 8px; }
  .k { min-width: 68px; height: 68px; padding: 0 12px; border-radius: 24px; font-size: 1.5rem; font-weight: 600; }
  .k.mod { font-size: 1.0625rem; min-width: 96px; }
  .k.mod.on { background: linear-gradient(180deg, #fff, rgba(226, 233, 255, 0.82)); color: #0a0c14; }
  .k.mic { display: inline-flex; align-items: center; justify-content: center; gap: 8px; }
  .yk { display: inline-flex; }
  .k.space { min-width: 240px; font-size: 1.0625rem; color: var(--dim); }
  .k.go { min-width: 96px; }
  .k:focus { transform: scale(1.1); z-index: 2; }
  .hint { font-size: 0.9375rem; color: var(--dim); margin-top: 4px; } 
  .tip { display: flex; align-items: center; gap: 18px; font-size: 1.1875rem; color: var(--dim); }
</style>
