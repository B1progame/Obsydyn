<script lang="ts">
  // Edit a rule for an automatic collection with the controller: a name, then conditions made of
  // a field, an operator and a value, each changed by left and right.
  import Row from './Row.svelte'
  import AskText from './AskText.svelte'
  import { tr } from './lang.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { FIELDS, OPS, opsFor, valuesFor, defaultCond, rules, PRESETS, type Rule, type Field, type Op } from './libmeta.svelte'
  let { initial, onsave, ondelete, onclose }: { initial?: Rule; onsave: (r: Rule) => void; ondelete?: () => void; onclose: () => void } = $props()
  // svelte-ignore state_referenced_locally
  let rule = $state<Rule>(initial ? structuredClone($state.snapshot(initial)) : { name: '', any: false, conds: [defaultCond()] })
  let naming = $state(false)
  // ready-made rules, shown only when making a new collection
  const sugg = $derived(initial ? [] : PRESETS.filter(p => !rules().some(r => r.name === p.name)))
  $effect(() => { backHandlers.ruleed = onclose; setTimeout(() => focusFirst(), 60); return () => { delete backHandlers.ruleed } })
  const setField = (i: number, f: Field) => (rule.conds[i] = defaultCond(f))
  const setOp = (i: number, o: Op) => (rule.conds[i].op = o)
  const label = (f: Field, v: string) => (f === 'status' ? tr(v === 'none' ? 'None' : v === 'backlog' ? 'Backlog' : 'Finished') : f === 'fav' ? tr(v === 'yes' ? 'Yes' : 'No') : v)
  const ok = $derived(rule.name.trim() && rule.conds.length)
</script>

<div class="re lg-scrim">
  <div class="panel lg" data-ov>
    <div class="lg-title">{tr('Automatic collection')}</div>
    <div class="lg-sub">{tr('Games that fit the rule join the collection on their own.')}</div>
    {#if sugg.length}
      <div class="sug"><span class="lg-cap">{tr('Suggestions')}</span>{#each sugg as p}<button class="chip plain" data-f onclick={() => { onsave(structuredClone($state.snapshot(p))); onclose() }}>{tr(p.name)}</button>{/each}</div>
    {/if}
    <div class="list scroll">
      <Row label={tr('Name')} kind="button" value={rule.name || tr('Set')} onclick={() => (naming = true)} />
      <Row label={tr('A game must fit')} kind="cycle" value={rule.any ? 'any' : 'all'} options={[{ v: 'all', l: tr('all conditions') }, { v: 'any', l: tr('any condition') }]} onchange={v => (rule.any = v === 'any')} />
      {#each rule.conds as c, i}
        <div class="cond">
          <Row label={tr('Field')} kind="cycle" value={c.field} options={FIELDS.map(([v, l]) => ({ v, l: tr(l) }))} onchange={v => setField(i, v as Field)} />
          <Row label={tr('Is')} kind="cycle" value={c.op} options={opsFor(c.field).map(o => ({ v: o, l: tr(OPS[o]) }))} onchange={v => setOp(i, v as Op)} />
          <Row label={tr('Value')} kind="cycle" value={c.value} options={valuesFor(c.field).map(v => ({ v, l: label(c.field, v) }))} onchange={v => (rule.conds[i].value = String(v))} />
          {#if rule.conds.length > 1}<Row label={tr('Remove this condition')} kind="button" danger value={tr('Remove')} onclick={() => rule.conds.splice(i, 1)} />{/if}
        </div>
      {/each}
      {#if rule.conds.length < 5}<Row label={tr('Add a condition')} kind="button" value={tr('Add')} onclick={() => rule.conds.push(defaultCond())} />{/if}
    </div>
    <div class="row">
      {#if ondelete}<button class="lg-pill" data-f onclick={() => { ondelete(); onclose() }}>{tr('Delete')}</button>{/if}
      <span class="sp"></span>
      <button class="lg-pill" data-f onclick={onclose}>{tr('Cancel')}</button>
      <button class="lg-pill pri" data-f disabled={!ok} onclick={() => { onsave({ ...$state.snapshot(rule), name: rule.name.trim() }); onclose() }}>{tr('Save')}</button>
    </div>
  </div>
</div>
{#if naming}<AskText title={tr('Name of the collection')} value={rule.name} placeholder={tr('For example Short games')} onsave={v => (rule.name = v)} onclose={() => (naming = false)} />{/if}

<style>
  .re { z-index: 75; }
  .panel { width: 1100px; max-width: calc(1920px - 64px); box-sizing: border-box; max-height: 960px; max-height: calc(1080px - 64px); padding: 40px 44px; display: flex; flex-direction: column; gap: 18px; }
  .list { display: flex; flex-direction: column; gap: 12px; overflow-y: auto; padding: 6px; max-height: 620px; }
  .cond { display: flex; flex-direction: column; gap: 8px; padding: 12px; border-radius: 28px; background: rgba(255, 255, 255, 0.04); }
  .sug { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 14px 18px; border-radius: 28px; background: rgba(255, 255, 255, 0.04); }
  .sug .lg-cap { margin-right: 6px; }
  .sug .chip { height: 44px; font-size: 1.0625rem; }
  .row { display: flex; align-items: center; gap: 12px; padding-top: 20px; border-top: 1px solid rgba(255, 255, 255, 0.09); }
  .panel :global(.lg-pill.pri) { height: 60px; padding: 0 34px; }
  .sp { flex: 1; }
</style>
