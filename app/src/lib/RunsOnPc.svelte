<script lang="ts">
  // "Does it run on my PC?" on a store page: the published requirements against this PC, line by line.
  // The comparison happens here; nothing about the PC is sent to the store.
  import Icon from './Icon.svelte'
  import { tr, tf, raw, locale } from './lang.svelte'
  import { extra } from './b28yapi'
  import { compare, type PcSpecs, type Requirements, type Verdict, type Field } from './compat'

  let { appid }: { appid: string } = $props()
  let reqs = $state<Requirements | null>(null)
  let pc = $state<PcSpecs | null>(null)
  let failed = $state(false)
  let open = $state(false)

  $effect(() => {
    const id = appid
    reqs = null; failed = false; open = false
    Promise.all([extra.storeRequirements(id, locale().startsWith('de')), extra.pcSpecs()])
      .then(([r, p]) => { if (id === appid) { reqs = r; pc = p } })
      .catch(() => { if (id === appid) failed = true })
  })
  const min = $derived(reqs && pc ? compare(reqs.minimum, pc) : null)
  const rec = $derived(reqs?.recommended && pc ? compare(reqs.recommended, pc) : null)

  const HEAD: Record<Verdict, string> = { ok: 'Meets the minimum', probably: 'Probably runs', no: 'Not enough', unknown: 'Cannot tell' }
  const MARK: Record<Verdict, string> = { ok: 'check', probably: 'check', no: 'x', unknown: 'eye' }
  const NAME: Record<Field, string> = { os: 'Windows', cpu: 'Processor', gpu: 'Graphics card', ram: 'Memory', storage: 'Free space' }
  const head = $derived(!min ? '' : min.overall === 'ok' && rec?.overall === 'ok' ? 'Meets the recommended' : HEAD[min.overall])
</script>

<div class="run lg-inset">
  <div class="top">
    <span class="mk {min?.overall ?? 'unknown'}"><Icon name={min ? MARK[min.overall] : 'gauge'} size={24} sw={2.4} /></span>
    <span class="t"><small>{tr('Does it run on my PC?')}</small><b>{failed ? tr('Cannot tell') : min ? tr(head) : tr('Looking…')}</b></span>
    {#if min?.lines.length}<button class="btn sm" data-f aria-expanded={open} onclick={() => (open = !open)}>{open ? tr('Hide') : tr('Details')}</button>{/if}
  </div>
  {#if failed}
    <p>{tr('The store did not answer.')}</p>
  {:else if min && !min.lines.length}
    <p>{tr('This page publishes no requirements that can be compared.')}</p>
  {:else if min && open}
    {#each min.lines as l (l.field)}
      <!-- focusable so a controller can walk down and the page scrolls with it -->
      <button class="ln plain" data-f>
        <span class="mk sm {l.verdict}"><Icon name={MARK[l.verdict]} size={16} sw={2.6} /></span>
        <span class="f">{tr(NAME[l.field])}</span>
        <span class="d"><span>{tf(l.why, ...l.args)}</span><small>{tf('Needs: {0}', raw(l.need))}</small><small>{tf('This PC: {0}', raw(l.have))}</small></span>
      </button>
    {/each}
    {#if rec?.lines.length}<p>{tf('Recommended settings: {0}', tr(rec.overall === 'ok' ? 'Meets the recommended' : HEAD[rec.overall]))}</p>{/if}
    <p class="small">{tr('A comparison with the published requirements, not a promise. Your PC data stays on this PC.')}</p>
  {/if}
</div>

<style>
  .run { padding: 18px 22px; border-radius: 30px; display: flex; flex-direction: column; gap: 12px; margin-top: 14px; }
  .top { display: flex; align-items: center; gap: 16px; }
  .t { flex: 1; display: flex; flex-direction: column; } .t small { color: var(--dim); font-size: 0.95rem; } .t b { font-size: 1.35rem; }
  .mk { width: 46px; height: 46px; border-radius: 50%; display: grid; place-items: center; flex: none; background: rgba(255, 255, 255, 0.12); }
  .mk.sm { width: 28px; height: 28px; }
  .mk.ok { background: rgba(52, 211, 153, 0.3); color: #a7f3d0; }
  .mk.probably { background: rgba(163, 230, 53, 0.22); color: #d9f99d; }
  .mk.no { background: rgba(248, 113, 113, 0.3); color: #fecaca; }
  .mk.unknown { color: #e5e7eb; }
  .ln { display: flex; gap: 12px; align-items: flex-start; text-align: left; padding: 8px 10px; margin: 0 -10px; border-radius: 18px; }
  .ln:focus { outline: none; background: rgba(255, 255, 255, 0.14); box-shadow: 0 0 0 3px #fff; }
  .f { width: 120px; flex: none; font-weight: 650; padding-top: 3px; }
  .d { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; } .d small { color: var(--dim); overflow-wrap: anywhere; }
  p { color: var(--dim); line-height: 1.45; } .small { font-size: 0.9rem; }
</style>
