<script lang="ts">
  // Report or block a person, with the website's steps and texts (web/src/lib/views/ReportSheet.svelte). What
  // goes to the owner of the server is exactly what is shown here.
  import { onMount } from 'svelte'
  import { on, call, block, errorText, type Message } from '../online.svelte'
  import { tr, tf, raw, locale } from '../lang.svelte'
  import { toast } from '../state.svelte'
  import { focusFirst } from '../nav'
  import Keys from '../Keys.svelte'
  import TextCaret from '../TextCaret.svelte'
  import { child, attempt, reportPeople } from './social.svelte'

  let { user = '', message = '', onclose }: { user?: string; message?: string; onclose: () => void } = $props()
  const REASONS = ['insult', 'threat', 'contact', 'content', 'other'] as const
  const LABEL = { insult: 'Insults or bullying', threat: 'Threat or blackmail', contact: 'Unwanted contact', content: 'Harmful pictures or content', other: 'Something else' }
  let people = $state<{ id: string; username: string; displayName: string }[]>([])
  let loading = $state(true)
  // svelte-ignore state_referenced_locally
  let who = $state(user)
  let reason = $state<(typeof REASONS)[number]>('insult')
  let note = $state(''), writing = $state(false), busy = $state(false), sure = $state(false)
  // svelte-ignore state_referenced_locally
  let chosen = $state<Record<string, boolean>>(message ? { [message]: true } : {})
  // the checkbox for the parents only for an account they manage; unknown counts as managed for a child
  let managed = $state(child()), toParent = $state(true)
  let messages = $state<Message[]>([])
  const person = $derived(people.find(p => p.id === who))
  const picked = $derived(messages.filter(m => chosen[m.id]))
  const when = (at: number) => new Date(at).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  const later = () => setTimeout(() => focusFirst('.sub [data-f]'), 60)

  onMount(() => {
    reportPeople().then(r => (people = r.people)).catch(e => (on.error = errorText(e))).finally(() => { loading = false; later() })
    call<{ managed: boolean }>('manage_mine').then(m => (managed = m.managed)).catch(() => {})
  })
  // what is readable on this PC right now; nothing is sent unless it is ticked
  $effect(() => {
    const id = who
    messages = []
    if (!id || !on.v?.friends.some(f => f.id === id)) return
    call<Message[]>('online_history', { user: id, before: null }).then(l => { if (who === id) messages = l.filter(m => m.text && !m.del && !m.re).slice(-20) }).catch(() => {})
  })

  function pick(id: string) { who = id; chosen = {}; sure = false; later() }
  async function send() {
    if (busy) return
    busy = true
    const list = picked.map(m => ({ at: m.at, mine: m.mine, text: m.text }))
    if (await attempt('report', { user: who, reason, note, messages: list, toParent: managed && toParent })) { toast('Report sent'); onclose() }
    busy = false
  }
  async function blockThem() {
    if (!person) return
    if (!sure) { sure = true; return }
    await block(who, true)
    if (!on.error) toast(tf('{0} is blocked', raw(person.displayName)))
    sure = false
  }
  export function back() {
    if (writing) { writing = false; later(); return true }
    return false
  }
</script>

<div class="sub lg-scrim">
  <div class="sheet lg" data-ov>
    <div class="lg-title">{tr('Report or block')}</div>
    {#if writing}
      <div class="field lg-field"><TextCaret value={note} placeholder="What happened? (optional)" /></div>
      <Keys bind:value={note} onenter={back} max={500} phone={false} />
      <div class="row"><span class="sp"></span><button class="lg-pill pri" data-f data-default onclick={back}>{tr('Done')}</button></div>
    {:else if !person}
      <div class="lg-sub">{loading ? tr('Loading…') : people.length ? tr('Who is it about?') : tr('There is nobody to report yet.')}</div>
      <div class="col">
        {#each people as p (p.id)}
          <button class="lg-pill sm quiet" data-f onclick={() => pick(p.id)}><span data-raw>{p.displayName} @{p.username}</span></button>
        {/each}
      </div>
      <div class="row"><span class="sp"></span><button class="lg-pill" data-f data-default onclick={onclose}>{tr('Cancel')}</button></div>
    {:else}
      <b data-raw>{person.displayName} @{person.username}</b>
      <div class="lg-sub">{tr('What is it about?')}</div>
      <div class="picks">
        {#each REASONS as r (r)}<button class="lg-pill sm" class:pri={reason === r} data-f aria-pressed={reason === r} onclick={() => (reason = r)}>{tr(LABEL[r])}</button>{/each}
      </div>
      <button class="input lg-field" data-f onclick={() => { writing = true; later() }}><span class:ph={!note} data-raw>{note || tr('What happened? (optional)')}</span></button>
      {#if messages.length}
        <div class="lg-sub">{tr('Attach messages (only the ticked ones)')}</div>
        <div class="msgs">
          {#each messages as m (m.id)}
            <button class="msg lg-inset" data-f role="checkbox" aria-checked={!!chosen[m.id]} onclick={() => (chosen[m.id] = !chosen[m.id])}>
              <i></i><span><small data-raw>{m.mine ? tr('Me') : person.displayName} · {when(m.at)}</small><span data-raw>{m.text}</span></span>
            </button>
          {/each}
        </div>
      {/if}
      {#if managed}
        <button class="msg lg-inset" data-f role="checkbox" aria-checked={toParent} onclick={() => (toParent = !toParent)}><i></i><span>{tr('Send to my parents too (they see it in the app on the PC)')}</span></button>
      {/if}
      <small class="note">{picked.length === 1 ? tr('Sent are: the person, the reason, your text and 1 message. The owner of the server can read this.') : tf('Sent are: the person, the reason, your text and {0} messages. The server’s owner can read this.', picked.length)}</small>
      <div class="row">
        <button class="lg-pill quiet" data-f onclick={blockThem}>{sure ? tf('Block {0}? You will no longer reach each other.', raw(person.displayName)) : tr('Block this person')}</button>
        <span class="sp"></span>
        <button class="lg-pill" data-f onclick={onclose}>{tr('Cancel')}</button>
        <button class="lg-pill pri" data-f data-default disabled={busy} onclick={send}>{tr('Send report')}</button>
      </div>
    {/if}
    {#if on.error}<p class="err" role="alert">{on.error}</p>{/if}
  </div>
</div>
