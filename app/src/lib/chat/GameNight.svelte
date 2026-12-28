<script lang="ts">
  // Game nights of one chat: see, answer, and (grown-ups) propose, change or call off. Texts and answers are
  // sealed for every device of everybody, like messages.
  import { onMount } from 'svelte'
  import { on } from '../online.svelte'
  import { tr, tf, raw, locale } from '../lang.svelte'
  import { focusFirst } from '../nav'
  import Keys from '../Keys.svelte'
  import TextCaret from '../TextCaret.svelte'
  import { social, child, loadPlans, savePlan, answerPlan, cancelPlan, type Plan, type Answer } from './social.svelte'

  let { conv, group, name, onclose }: { conv: string; group: boolean; name: (user: string) => string; onclose: () => void } = $props()
  const answers: Answer[] = ['yes', 'maybe', 'no']
  const LABEL = { yes: 'Yes', maybe: 'Maybe', no: 'No' }
  const plans = $derived(social.plans.filter(p => p.conv === conv))
  const later = (sel = '.sub [data-f]') => setTimeout(() => focusFirst(sel), 60)

  let editing = $state<{ id?: string } | null>(null), sure = $state(''), busy = $state(false), bad = $state(false)
  let title = $state(''), note = $state(''), games = $state(['', '', ''])
  /** days from today, and the minute of that day */
  let day = $state(1), minute = $state(19 * 60)
  let field = $state<number | null>(null)

  onMount(() => { void loadPlans().then(() => later()) })

  const midnight = () => new Date().setHours(0, 0, 0, 0)
  const at = $derived.by(() => { const d = new Date(midnight()); d.setDate(d.getDate() + day); d.setHours(Math.floor(minute / 60), minute % 60, 0, 0); return d.getTime() })
  const date = (ms: number) => new Date(ms).toLocaleString(locale(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  const dayText = $derived(new Date(at).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' }))
  const timeText = $derived(new Date(at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }))
  const move = (d: number) => (day = Math.min(89, Math.max(0, day + d)))
  const turn = (m: number) => (minute = (minute + m + 1440) % 1440)

  function open(p?: Plan) {
    editing = { id: p?.id }
    title = p?.text?.title ?? ''; note = p?.text?.note ?? ''
    games = [0, 1, 2].map(i => p?.text?.games[i] ?? '')
    day = 1; minute = 19 * 60; bad = false; field = null
    if (p) {
      const d = new Date(p.at)
      minute = d.getHours() * 60 + d.getMinutes()
      day = Math.max(0, Math.round((new Date(p.at).setHours(0, 0, 0, 0) - midnight()) / 86400_000))
    }
    later()
  }
  const value = () => field === null ? '' : field === 0 ? title : field === 4 ? note : games[field - 1]
  const type = (v: string) => { if (field === 0) title = v; else if (field === 4) note = v; else if (field !== null) games[field - 1] = v }
  function write(f: number) { field = f; later() }
  async function submit() {
    if (busy) return
    bad = !(at > Date.now() + 60_000 && at < Date.now() + 90 * 86400_000)
    if (bad) return
    busy = true
    if (await savePlan(conv, group, { title, games, note }, at, editing?.id)) { editing = null; later() }
    busy = false
  }
  async function respond(p: Plan, a: Answer) { if (!busy) { busy = true; await answerPlan(p, a); busy = false } }
  async function callOff(id: string) {
    if (sure !== id) { sure = id; return }
    sure = ''
    await cancelPlan(id)
    later()
  }
  export function back() {
    if (field !== null) { field = null; later(); return true }
    if (editing) { editing = null; later(); return true }
    return false
  }
  const label = (f: number) => f === 0 ? tr('Title') : f === 4 ? tr('Note') : tf('Game {0}', f)
</script>

<div class="sub lg-scrim">
  <div class="sheet lg" data-ov>
    <div class="lg-title">{editing ? tr(editing.id ? 'Change game night' : 'Propose a game night') : tr('Game night')}</div>
    {#if editing && field !== null}
      <div class="lg-sub">{label(field)}</div>
      <div class="field lg-field"><TextCaret value={value()} placeholder="" /></div>
      <Keys bind:value={value, type} onenter={back} max={field === 4 ? 200 : 60} phone={false} />
      <div class="row"><span class="sp"></span><button class="lg-pill pri" data-f data-default onclick={back}>{tr('Done')}</button></div>
    {:else if editing}
      <div class="lg-sub">{tr('Day and time')}</div>
      <div class="row">
        <button class="lg-pill sm" data-f onclick={() => move(-1)} aria-label={tr('Earlier day')}>−</button>
        <b class="val">{dayText}</b>
        <button class="lg-pill sm" data-f onclick={() => move(1)} aria-label={tr('Later day')}>+</button>
        <span class="sp"></span>
        <button class="lg-pill sm" data-f onclick={() => turn(-15)} aria-label={tr('Earlier time')}>−</button>
        <b class="val">{timeText}</b>
        <button class="lg-pill sm" data-f onclick={() => turn(15)} aria-label={tr('Later time')}>+</button>
      </div>
      {#each [0, 1, 2, 3, 4] as f (f)}
        {@const text = f === 0 ? title : f === 4 ? note : games[f - 1]}
        <button class="input lg-field" data-f onclick={() => write(f)}><span class="ph">{label(f)}</span><span data-raw>{text}</span></button>
      {/each}
      <small class="note">{editing.id ? tr('With a new time everyone answers again.') : tr('A reminder comes 30 minutes before, unless you said no.')}</small>
      {#if bad}<p class="err" role="alert">{tr('Choose a time ahead, at most 90 days.')}</p>{/if}
      <div class="row">
        <span class="sp"></span>
        <button class="lg-pill" data-f onclick={back}>{tr('Cancel')}</button>
        <button class="lg-pill pri" data-f data-default disabled={busy} onclick={submit}>{tr(editing.id ? 'Save' : 'Propose')}</button>
      </div>
    {:else}
      {#each plans as p (p.id)}
        <article class="lg-inset night">
          <b data-raw>{p.text?.title || tr('Game night')}</b>
          <small>{date(p.at)} · {p.owner === on.v?.me?.id ? tr('From you') : tf('From {0}', raw(name(p.owner)))}</small>
          {#if p.text}
            {#if p.text.games.length}<span data-raw>{p.text.games.join(' · ')}</span>{/if}
            {#if p.text.note}<span data-raw>{p.text.note}</span>{/if}
          {:else}<small>{tr('The details are sealed for your other devices.')}</small>{/if}
          {#each Object.entries(p.answers) as [user, a] (user)}<small><span data-raw>{name(user)}</span>: {tr(LABEL[a])}</small>{/each}
          <div class="row">
            <span class="note">{tr('Your answer')}</span>
            {#each answers as a (a)}
              <button class="lg-pill sm" class:pri={p.answers[on.v?.me?.id ?? ''] === a} data-f aria-pressed={p.answers[on.v?.me?.id ?? ''] === a} onclick={() => respond(p, a)}>{tr(LABEL[a])}</button>
            {/each}
            <span class="sp"></span>
            {#if p.owner === on.v?.me?.id && !child()}
              {#if p.text}<button class="lg-pill sm quiet" data-f onclick={() => open(p)}>{tr('Change')}</button>{/if}
              <button class="lg-pill sm quiet" data-f onclick={() => callOff(p.id)}>{sure === p.id ? tr('Really call off') : tr('Call off')}</button>
            {/if}
          </div>
        </article>
      {/each}
      <div class="row">
        {#if !child()}<button class="lg-pill" data-f onclick={() => open()}>{tr('Propose a game night')}</button>{/if}
        <span class="sp"></span>
        <button class="lg-pill" data-f data-default onclick={onclose}>{tr('Close')}</button>
      </div>
    {/if}
    {#if on.error}<p class="err" role="alert">{on.error}</p>{/if}
  </div>
</div>
