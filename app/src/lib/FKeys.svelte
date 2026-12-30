<script lang="ts">
  // F1 to F12 on Linux: some keyboards are taken for an Apple one, and these keys then change volume and brightness.
  // One switch turns that around (the system asks for the password); a test shows what a key really sends.
  import Row from './Row.svelte'
  import { api, type FKeys } from './api'
  import { toast } from './state.svelte'
  import { tr, tf } from './lang.svelte'
  let st = $state<FKeys | null>(null)
  let busy = $state(false)
  let testing = $state(false)
  let got = $state<string[]>([])
  $effect(() => { api.fkeysStatus().then(s => (st = s)).catch(() => {}) })

  async function set(on: boolean) {
    if (busy) return
    busy = true
    try { st = await api.fkeysSet(on); toast(tr(on ? 'F1 to F12 are function keys now. It stays that way after a restart.' : 'F1 to F12 are back to how the system had them.'), 5000) }
    catch (e) { if (String(e) !== 'cancelled') toast(String(e), 7000); st = await api.fkeysStatus().catch(() => st) }
    busy = false
  }
  const NAV = ['Enter', 'Escape', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Backspace', ' ']
  $effect(() => {
    if (!testing) return
    const h = (e: KeyboardEvent) => {
      if (NAV.includes(e.key)) return
      e.preventDefault(); e.stopImmediatePropagation()
      const k = e.key === 'Unidentified' ? tr('an unknown key') : e.key
      if (!got.includes(k)) got = [...got, k].slice(-12)
    }
    window.addEventListener('keydown', h, true)
    const t = setTimeout(() => (testing = false), 30000)
    return () => { window.removeEventListener('keydown', h, true); clearTimeout(t) }
  })
  const desc = $derived(!st ? '' : !st.keyboards.length
    ? tr('No connected keyboard is changed by the system. If F1 to F12 still change volume or brightness, the keyboard does it itself: look for its Fn lock or its Windows and Mac switch.')
    : st.media ? tf('{0}: these keys change volume and brightness now, because the system takes the keyboard for one from Apple. Turn this on to get F1 to F12. The system asks for your password.', st.keyboards.join(', '))
    : tf('{0}: F1 to F12 work as function keys.', st.keyboards.join(', ')))
  const result = $derived(got.length ? tf('Arrived: {0}', got.join(', ')) : testing ? tr('Press F1 to F12 now. If nothing appears here, the key sends volume, brightness or media instead.') : tr('Shows for 30 seconds what your F keys really send'))
</script>

<div class="sub">{tr('Keyboard')}</div>
{#if st && !st.keyboards.length && !st.kept}<Row label="F1 to F12 as function keys" {desc} />
{:else}<Row label="F1 to F12 as function keys" {desc} kind="toggle" on={!!st && !st.media} onchange={v => set(!!v)} />{/if}
<Row label="Test the F keys" desc={result} kind="button" value={testing ? 'Stop' : 'Test'} onclick={() => { if (!testing) got = []; testing = !testing }} />

<style>
  .sub { font-size: 0.9375rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--dim); margin: 40px 6px 14px; }
</style>
