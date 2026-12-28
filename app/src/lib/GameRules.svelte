<script lang="ts">
  // How this game takes its language and its player name. The detector looks at the game's engine, its own
  // settings files and the start options it accepts, and says what it found and how sure it is. A sure finding is
  // used from the next start; anything else waits until the person confirms it once. The person can always choose
  // the file and the key themselves. Shown on the game page, below the players.
  import Row from './Row.svelte'
  import { toast } from './state.svelte'
  import { api, type SnCand, type SnDetect, type SnFile, type SnSection } from './api'
  import { tr, tf, raw } from './lang.svelte'
  import type { Game } from './types'
  let { g, onrules }: { g: Game; onrules?: (r: { lang: boolean; name: boolean }) => void } = $props()

  type What = 'lang' | 'name'
  let det = $state<SnDetect | null>(null)
  let open = $state<What | null>(null)
  let view = $state<'cands' | 'files' | 'keys'>('cands')
  let files = $state<SnFile[]>([])
  let keys = $state<SnCand[]>([])
  let busy = $state(false)

  async function load() {
    const id = g.id
    const d = await api.snDetect(id).catch(() => null)
    if (id !== g.id) return
    det = d
    const live = (s?: SnSection) => !!s && (s.state === 'rule' || (s.state === 'found' && s.found.some(c => c.sure === 'sure' && (c.how === 'file' || c.how === 'registry'))))
    onrules?.({ lang: live(d?.lang), name: live(d?.name) })
  }
  $effect(() => { g.id; det = null; open = null; load() })

  const file = (p: string) => p.split(/[\\/]/).pop() || p
  const sec = (w: What) => (w === 'lang' ? det?.lang : det?.name)
  const sure = (c: SnCand) => (c.sure === 'sure' ? tr('Sure') : c.sure === 'likely' ? tr('Likely') : tr('Possible'))

  /** one whole sentence: where the game keeps it, and optionally what follows (never glued from pieces) */
  function where(c: SnCand, tail: '' | 'next' | 'auto' = ''): string {
    const k = raw(c.key.replace(/_h\d+$/, ''))
    if (c.how === 'file') return tail === 'next' ? tf('Found in {0} (key {1}). Used from the next start.', raw(file(c.file)), raw(c.key)) : tail === 'auto' ? tf('Found in {0} (key {1}). Obsydyn found it on its own.', raw(file(c.file)), raw(c.key)) : tf('Found in {0} (key {1}).', raw(file(c.file)), raw(c.key))
    if (c.how === 'registry') return tail === 'next' ? tf('Found in the Windows registry (key {0}). Used from the next start.', k) : tail === 'auto' ? tf('Found in the Windows registry (key {0}). Obsydyn found it on its own.', k) : tf('Found in the Windows registry (key {0}).', k)
    if (c.how === 'arg') return tail === 'next' ? tf('Set by the start option {0}. Used from the next start.', raw(c.file)) : tf('Set by the start option {0}.', raw(c.file))
    if (c.how === 'info') return tf('Recorded at install: {0}', raw(c.current))
    return tr(c.note)
  }
  function status(w: What): { desc: string; value: string } {
    const s = sec(w)
    if (!s) return { desc: '', value: '' }
    if (s.rule) return { desc: where(s.rule, s.rule.auto ? 'auto' : ''), value: 'Change' }
    const best = s.found.find(c => c.sure === 'sure' && (c.how === 'file' || c.how === 'registry' || c.how === 'arg'))
    if (best) return { desc: where(best, 'next'), value: 'Change' }
    if (s.found.length) return { desc: tf('Obsydyn found {0} possible places. Check one and confirm it.', String(s.found.length)), value: 'Check' }
    return { desc: s.sentence ? tr(s.sentence) : tr('Not found. Choose the file.'), value: 'Choose' }
  }
  const shown = (w: What) => { const s = sec(w); return !!s && (s.state === 'rule' || s.state === 'found' || (s.state === 'none' && !(det?.steam && w === 'lang'))) }

  function toggle(w: What) { open = open === w ? null : w; view = 'cands'; files = []; keys = [] }
  async function confirm(c: SnCand) {
    busy = true
    try { await api.snConfirm(g.id, c); toast('Saved. It is used from the next start.'); await load(); open = null } catch (e) { toast(String(e)) }
    busy = false
  }
  async function stop(w: What) { try { await api.snClear(g.id, w); toast('Stopped. The game keeps its own value.'); await load(); open = null } catch (e) { toast(String(e)) } }
  async function again(w: What) { await api.snReset(g.id, w).catch(() => {}); await load() }
  async function pickFiles() { view = 'files'; files = await api.snFiles(g.id).catch(() => []) }
  async function pickKeys(w: What, f: SnFile) { view = 'keys'; keys = []; keys = await api.snKeys(g.id, w, f.path).catch(() => []) }
  const canUse = (c: SnCand) => c.how === 'file' || c.how === 'registry' || c.how === 'arg'
</script>

{#if det && (shown('lang') || shown('name'))}
  <div class="sub">{tr('How this game takes language and name')}</div>
  {#each ['lang', 'name'] as const as w (w)}
    {#if shown(w)}
      {@const s = sec(w)!}
      {@const st = status(w)}
      <Row label={w === 'lang' ? 'Where the game keeps its language' : 'Where the game keeps the player name'} desc={st.desc} kind="button" value={st.value} onclick={() => toggle(w)} />
      {#if open === w}
        <div class="pick">
          {#if view === 'cands'}
            {#each s.found as c (c.file + c.key + c.how)}
              <Row label={c.how === 'file' ? tf('{0}, key {1}', raw(file(c.file)), raw(c.key)) : where(c)} desc={[sure(c), c.current ? tf('Now: {0}', raw(c.current)) : '', c.note ? tr(c.note) : ''].filter(Boolean).join(' · ')} kind="button" value={canUse(c) ? (s.rule && s.rule.file === c.file && s.rule.key === c.key ? 'In use' : 'Use this') : ''} disabled={busy || !canUse(c)} onclick={() => confirm(c)} />
            {/each}
            <Row label="Choose another file" desc="Pick the game's settings file and the key that holds it." kind="button" value="Choose" onclick={pickFiles} />
            {#if s.rule}<Row label="Stop using this" desc="The game gets its own value back." kind="button" danger value="Stop" onclick={() => stop(w)} />{/if}
            {#if !s.rule && !s.found.length}<Row label="Look again" kind="button" value="Look" onclick={() => again(w)} />{/if}
          {:else if view === 'files'}
            {#each files as f (f.path)}
              <Row label={f.name} desc={tr(f.place)} kind="button" value="Open" onclick={() => pickKeys(w, f)} />
            {:else}
              <div class="lead">{tr('No settings files found for this game.')}</div>
            {/each}
            <Row label="Back" kind="button" value="" onclick={() => (view = 'cands')} />
          {:else}
            {#each keys as c (c.section + c.key)}
              <Row label={c.section ? tf('{0}, key {1}', raw(c.section), raw(c.key)) : tf('Key {0}', raw(c.key))} desc={[c.sure === 'guess' ? '' : sure(c), tf('Now: {0}', raw(c.current))].filter(Boolean).join(' · ')} kind="button" value="Use this" disabled={busy} onclick={() => confirm(c)} />
            {:else}
              <div class="lead">{tr('Nothing to choose in this file.')}</div>
            {/each}
            <Row label="Back" kind="button" value="" onclick={() => (view = 'files')} />
          {/if}
        </div>
      {/if}
    {/if}
  {/each}
  <div class="cap">{tr('Obsydyn keeps a copy of the original file. After you quit, the value is put back as it was before.')}</div>
{/if}

<style>
  .sub { font-size: 0.9375rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--faint); margin: 18px 4px 2px; }
  .pick { margin: 2px 0 8px 18px; display: grid; gap: 6px; }
  .cap { font-size: 0.9375rem; color: var(--dim); margin: 6px 8px 10px; }
  .lead { font-size: 1.0625rem; color: var(--dim); padding: 4px 8px 8px; }
</style>
