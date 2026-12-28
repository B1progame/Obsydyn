<script lang="ts">
  // The background recorder: a small program without a window that looks about once a minute which games of the
  // library run, from any launcher, and keeps their plays, also while Obsydyn is closed.
  import Row from './Row.svelte'
  import Icon from './Icon.svelte'
  import { api, type RecorderInfo } from './api'
  import { app, gs, setG, toast } from './state.svelte'
  import { pairs } from './Opt'
  import { tr, tf, raw } from './lang.svelte'
  import { onMount, onDestroy } from 'svelte'

  let info = $state<RecorderInfo | null>(null)
  let timer = 0
  const load = () => api.recorderInfo().then(i => (info = i)).catch(() => {})
  onMount(() => { load(); timer = window.setInterval(load, 15000) })
  onDestroy(() => clearInterval(timer))

  const FOR = $derived(pairs([
    ['last', 'Whoever used Obsydyn last'],
    ...app.profiles.filter(p => p.id != null && p.kind.kind !== 'guest').map(p => [String(p.id), p.name] as [string, string]),
  ]))
  const clock = (t: number) => new Date(t * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const mins = (s: number) => (s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min` : `${Math.max(1, Math.round(s / 60))} min`)

  const status = $derived.by(() => {
    if (!info || !info.on) return tr('Off')
    if (!info.running) return tr('Not running now. It starts when you sign in to this PC.')
    if (info.state === 'waiting') return tr('Obsydyn is open, so the recorder rests and Obsydyn records.')
    if (info.playing.length) return tf('Recording: {0}', raw(info.playing.join(', ')))
    return tf('Running, last looked at {0}', clock(info.looked))
  })

  async function turn(v: unknown) {
    try {
      await api.recorderSet(!!v)
      app.g['recorder'] = v ? 'on' : 'off'
      toast(v ? tr('Recorder on') : tr('Recorder off'))
    } catch (e) { toast(String(e)) }
    load()
  }
</script>

<Row label="Record games in the background" desc="Notes which games you play and how long programs are used, also when Obsydyn is closed. Everything stays on this PC." kind="toggle" on={info?.on ?? gs('recorder') === 'on'} onchange={turn} />
{#if info?.on}
  <Row label="Record for" desc="Plays are written to this profile. Family limits are not changed by this." kind="cycle" value={gs('recorder_for', 'last')} options={FOR} onchange={(v) => { setG('recorder_for', String(v)); load() }} />
  <Row label="Status" kind="info" value={status} />
  {#if info.today.length || info.found.length}
    <div class="rec lg-inset quiet">
      <div class="rh">{tr('Found in the last day')}</div>
      {#each info.today as [title, secs]}<div class="rl"><Icon name="play" size={20} /><span data-raw>{title}</span><b>{mins(secs)}</b></div>{/each}
      {#each info.found as [title]}<div class="rl"><Icon name="plus" size={20} /><span>{tf('New game: {0}', raw(title))}</span></div>{/each}
    </div>
  {/if}
{/if}

<style>
  .rec { display: flex; flex-direction: column; gap: 10px; padding: 16px 22px; border-radius: 26px; }
  .rh { font-size: 0.8125rem; letter-spacing: 0.08em; text-transform: uppercase; color: var(--dim); }
  .rl { display: flex; align-items: center; gap: 12px; font-size: 1.0625rem; color: var(--ink); }
  .rl span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .rl b { font-weight: 600; color: var(--dim); font-variant-numeric: tabular-nums; }
  .rl :global(svg) { color: var(--dim); flex: none; }
</style>
