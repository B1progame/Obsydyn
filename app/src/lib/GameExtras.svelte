<script lang="ts">
  // More settings on a game page: Backlog and Finished, notes, details (genre, year, developer, description),
  // commands before and after, the shader cache, and a log of what Obsydyn did to start the game.
  import Row from './Row.svelte'
  import AskText from './AskText.svelte'
  import { app, gs, setG, toast } from './state.svelte'
  import { tr } from './lang.svelte'
  import { api, type StartInfo } from './api'
  import { statusOf, setStatus, suggestion, notesOf, setNotes, metaOf, metaOver, setMeta, fetchMeta, type Status, type Meta } from './libmeta.svelte'
  import type { Game } from './types'
  let { g }: { g: Game } = $props()

  const status = $derived(statusOf(g.id))
  const hint = $derived(suggestion(g))
  const notes = $derived(notesOf(g.id))
  const meta = $derived(metaOf(g.id))
  const typed = $derived(metaOver(g.id))
  let ask = $state<null | { title: string; desc?: string; value: string; save: (v: string) => void }>(null)

  // ---- notes ----
  const addNote = () => (ask = { title: tr('A note for this game'), desc: tr('A reminder, a code, where you stopped.'), value: '', save: v => v && setNotes(g.id, [...notes, v]) })
  const editNote = (i: number) => (ask = { title: tr('Note'), value: notes[i], save: v => setNotes(g.id, v ? notes.map((n, j) => (j === i ? v : n)) : notes.filter((_, j) => j !== i)) })

  // ---- details ----
  const FIELD: [keyof Meta, string][] = [['genre', 'Genre'], ['year', 'Release year'], ['developer', 'Developer'], ['description', 'Description']]
  const editMeta = (k: keyof Meta, label: string) => (ask = { title: tr(label), desc: tr('Empty: use what was found.'), value: typed[k] ?? '', save: v => setMeta(g.id, k, v) })
  let fetching = $state(false)
  async function fetchIt() { fetching = true; const ok = await fetchMeta(g); fetching = false; if (ok) toast('Details found on Steam. Your own entries stay.') }
  const resetMeta = async () => { await setG('meta:' + g.id, ''); toast('Your entries were removed') }

  // ---- commands before and after ----
  type Hooks = { pre: string; post: string; timeout: number }
  const hooks = $derived<Hooks>({ pre: '', post: '', timeout: 15, ...(() => { try { return JSON.parse(gs('hooks:' + g.id, '{}')) } catch { return {} } })() })
  const saveHooks = (h: Hooks) => setG('hooks:' + g.id, !h.pre && !h.post ? '' : JSON.stringify(h))
  const editHook = (k: 'pre' | 'post') => (ask = { title: tr(k === 'pre' ? 'Command before the game starts' : 'Command after the game closes'), desc: tr('Runs through the system shell with your rights. Only use commands you trust. Empty: none.'), value: hooks[k], save: v => saveHooks({ ...hooks, [k]: v.trim() }) })

  // ---- shader cache (Linux, Windows games without Steam) ----
  const cacheOn = $derived(gs('shadercache:' + g.id, 'on') !== 'off')

  // ---- what Obsydyn did ----
  let info = $state<StartInfo | null>(null)
  const load = () => { const id = g.id; api.startLog(id).then(v => { if (id === g.id) info = v }).catch(() => (info = null)) }
  $effect(() => { g.id; app.running.length; info = null; load() })
  const when = (t: number) => new Date(t * 1000).toLocaleString()
  const command = $derived(info?.log ? [info.log.program, ...info.log.args].join(' ') : '')
  /** The report holds no environment values and no profile names. Nothing is sent: it is copied and saved. */
  function report() {
    const l = info?.log
    return [
      'Obsydyn start report', `Game: ${g.title}`, `Id: ${g.id}`, `Source: ${g.source}`, `System: ${app.platform}`, `Version: ${app.version}`,
      `Launcher found: ${info?.launcher ?? ''}`, `Start command: ${command || 'none yet'}`, `Environment names: ${l?.env.join(', ') || 'none'}`,
      `Last start: ${l ? `${when(l.at)}, ${l.ok ? 'started' : 'failed'}, ${l.message}` : 'never'}`,
      info?.hooks ? `Commands before and after:\n${info.hooks}` : '', info?.cache ? `Shader cache: ${info.cache}` : '',
    ].filter(Boolean).join('\n')
  }
  async function send() {
    const text = report()
    let copied = false
    try { await navigator.clipboard.writeText(text); copied = true } catch {}
    try { const f = await api.saveStartReport(g.id, text); toast(copied ? `Report copied and saved to ${f}` : `Report saved to ${f}`, 7000) }
    catch { toast(copied ? 'Report copied. Paste it where you want to share it.' : 'The report could not be saved') }
  }
  const STATUS = [{ v: '', l: 'None' }, { v: 'backlog', l: 'Backlog' }, { v: 'finished', l: 'Finished' }]
</script>

<div class="x">
  <div class="sub">{tr('Backlog and Finished')}</div>
  <Row label={tr('Mark')} desc={tr('Set by hand. Library has a filter for each.')} kind="cycle" value={status} options={STATUS} onchange={v => setStatus(g.id, String(v) as Status)} />
  {#if hint}<Row label={tr('Suggestion')} desc={tr(hint.why)} kind="button" value={tr(hint.status === 'backlog' ? 'Mark as Backlog' : 'Mark as Finished')} onclick={() => setStatus(g.id, hint.status)} />{/if}

  <div class="sub">{tr('Notes')}</div>
  {#each notes as n, i}<Row label={n} kind="button" value={tr('Edit')} onclick={() => editNote(i)} />{/each}
  <Row label={tr('Add a note')} desc={tr('Typed with the on-screen keys when you play with a controller.')} kind="button" value={tr('Write')} onclick={addNote} />

  <div class="sub">{tr('Details')}</div>
  {#each FIELD as [k, label]}<Row label={tr(label)} desc={typed[k] ? tr('Your entry') : meta[k] ? tr('As found') : ''} kind="button" value={meta[k] ? meta[k].slice(0, 36) : tr('Add')} onclick={() => editMeta(k, label)} />{/each}
  <Row label={tr('Find details on Steam')} desc={tr('Fills only what you left empty. A rescan never removes your entries.')} kind="button" value={fetching ? tr('Looking…') : tr('Find')} onclick={fetchIt} />
  {#if Object.keys(typed).length}<Row label={tr('Remove my entries')} kind="button" value={tr('Reset')} onclick={resetMeta} />{/if}

  <div class="sub">{tr('Commands')}</div>
  <div class="warn">{tr('These commands run on this PC with your rights, for example to set a display mode. A wrong command can change or delete files. Obsydyn stops a command after the time limit and keeps its output in the log below.')}</div>
  <Row label={tr('Before the game starts')} desc={hooks.pre} kind="button" value={hooks.pre ? tr('Change') : tr('None')} onclick={() => editHook('pre')} />
  <Row label={tr('After the game closes')} desc={hooks.post} kind="button" value={hooks.post ? tr('Change') : tr('None')} onclick={() => editHook('post')} />
  <Row label={tr('Time limit')} desc={tr('A command that takes longer is stopped.')} kind="cycle" value={String(hooks.timeout)} options={[5, 15, 30, 60, 120].map(n => ({ v: String(n), l: n + ' s' }))} onchange={v => saveHooks({ ...hooks, timeout: +v })} />

  {#if app.platform === 'linux'}
    <div class="sub">{tr('Shaders')}</div>
    <Row label={tr('Own shader cache')} desc={tr('For Windows games started through Proton or Wine without Steam: shaders compiled once are kept in a folder of this game (DXVK_STATE_CACHE_PATH and the driver cache). Steam games use Steam shader pre-caching: turn it on in Steam under Settings, Downloads, Shader Pre-Caching.') + (info?.cache ? ' ' + info.cache : '')} kind="toggle" on={cacheOn} onchange={v => setG('shadercache:' + g.id, v ? 'on' : 'off')} />
  {/if}

  <div class="sub">{tr('What Obsydyn did for this game')}</div>
  {#if info}
    <Row label={tr('Launcher found')} kind="info" value={info.launcher} />
    <Row label={tr('Start command')} desc={command || tr('Not started yet')} kind="info" value="" />
    <Row label={tr('Last start')} desc={info.log ? when(info.log.at) + ' · ' + info.log.via : ''} kind="info" value={info.log ? tr(info.log.ok ? 'Started' : 'Failed') + (info.log.ok ? '' : ': ' + info.log.message) : tr('Never')} />
    {#if info.hooks}<Row label={tr('Command output')} desc={info.hooks} kind="info" value="" />{/if}
    <Row label={tr('Report a wrong start')} desc={tr('Copies a short text and saves it as a file. Nothing is sent anywhere. It holds no passwords or environment values.')} kind="button" value={tr('Copy and save')} onclick={send} />
  {/if}
</div>

{#if ask}<AskText title={ask.title} desc={ask.desc ?? ''} value={ask.value} onsave={v => ask?.save(v)} onclose={() => (ask = null)} />{/if}

<style>
  .x { display: flex; flex-direction: column; gap: 12px; }
  .sub { font-size: 0.9375rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--faint); margin: 18px 4px 2px; }
  .warn { margin: 0 4px; padding: 14px 18px; border-radius: 18px; font-size: 1rem; line-height: 1.45; color: #ffb8b8; background: rgba(255, 90, 90, 0.1); border: 1px solid rgba(255, 120, 120, 0.25); }
</style>
