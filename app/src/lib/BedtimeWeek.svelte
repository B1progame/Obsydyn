<script module lang="ts">
  import { api } from './api'
  import { toast } from './state.svelte'
  import { askParent as ask, lockText } from './parent.svelte'

  /** The times a night can be set to; press a day for the next one. */
  export const BED_STEPS = ['off', '19:30', '20:00', '20:30', '21:00', '21:30', '22:00', '22:30', '23:00', '23:30', '00:00', '00:30']

  /** The switch "a bedtime for each night". Turning it on keeps the bedtime every night had until now. One PIN question for all. */
  export async function switchBed(profile: number, flat: string, on: boolean, after?: (k: string, v: string) => void): Promise<boolean> {
    const pin = await ask('Parent PIN', profile)
    if (pin === null) return false
    const put = async (k: string, v: string) => {
      const r = await api.familySet(profile, k, v, pin || undefined)
      if (!r.ok) { toast(lockText(r) || 'Wrong PIN'); return false }
      after?.(k, v)
      return true
    }
    if (on) for (let d = 0; d < 7; d++) if (!(await put('bed_d' + d, flat || 'off'))) return false
    return put('bedtime_wd', String(on))
  }

  /** A parent lets the child stay up tonight (or takes it back). Asks for the parent PIN of this child. */
  export async function skipTonight(profile: number, on: boolean): Promise<boolean> {
    const pin = await ask('Parent PIN', profile)
    if (pin === null) return false
    const r = await api.familyBedSkip(profile, on, pin)
    if (!r.ok) { toast(lockText(r) || 'Wrong PIN'); return false }
    return true
  }
</script>

<script lang="ts">
  import HintText from './HintText.svelte'
  // Family: a bedtime for each night of one profile, for example later on Friday and Saturday. Press a night to go to
  // the next time, Y goes back. A night belongs to the day it starts on. The app keeps the clock and ends the game
  // calmly: a card 10 minutes and 1 minute before, then it asks the game to close so the game saves (familyx.rs).
  import { onMount } from 'svelte'
  import { tr, tf, locale } from './lang.svelte'

  let { profile, get, put }: { profile: number; get: (k: string) => string; put: (k: string, v: string) => Promise<boolean> } = $props()
  let st = $state<{ bed_left: number | null; bed_ok: boolean } | null>(null)
  async function refresh() { try { st = await api.familyStatus(profile) } catch { st = null } }
  onMount(refresh)
  $effect(() => { profile; refresh() })

  const value = (d: number) => { const v = get('bed_d' + d); return v === '' ? 'off' : v }
  const idx = (d: number) => { const i = BED_STEPS.indexOf(value(d)); return i < 0 ? 0 : i }
  async function step(d: number, by: number) {
    await put('bed_d' + d, BED_STEPS[(idx(d) + by + BED_STEPS.length) % BED_STEPS.length])
    refresh()
  }
  const day = (d: number) => new Date(2024, 0, 1 + d).toLocaleDateString(locale(), { weekday: 'short' })
  const long = (d: number) => new Date(2024, 0, 1 + d).toLocaleDateString(locale(), { weekday: 'long' })
  const today = (new Date().getDay() + 6) % 7
  const label = (v: string) => (v === 'off' ? tr('No bedtime') : v)
  async function skip(on: boolean) { if (await skipTonight(profile, on)) { toast(on ? 'Tonight is free. Bedtime starts again tomorrow.' : 'Bedtime counts tonight again.', 4200, 'family'); refresh() } }
  const mins = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`)
</script>

<div class="bw lg-inset" role="group" aria-label={tr('Bedtime for each night')}>
  <div class="days">
    {#each [0, 1, 2, 3, 4, 5, 6] as d}
      <button class="day plain" class:now={d === today} data-f onclick={() => step(d, 1)} onoptions={() => step(d, -1)} aria-label="{long(d)}: {label(value(d))}">
        <span class="n">{day(d)}</span>
        <span class="v" class:off={value(d) === 'off'}>{label(value(d))}</span>
      </button>
    {/each}
  </div>
  <div class="foot">
    <span class="state">
      {#if st?.bed_ok}{tr('Tonight is free: games are not ended.')}
      {:else if st?.bed_left != null && st.bed_left > 0}{tf('Bedtime in {0}', mins(st.bed_left))}
      {:else if st?.bed_left != null}{tr('It is bedtime now.')}
      {:else}{tr('No bedtime tonight.')}{/if}
    </span>
    {#if st?.bed_ok}
      <button class="lg-pill" data-f onclick={() => skip(false)}>{tr('Count bedtime again')}</button>
    {:else}
      <button class="lg-pill" data-f onclick={() => skip(true)}>{tr('Allow tonight')}</button>
    {/if}
  </div>
  <div class="hint"><HintText text='Press a night for the next time, [y] for the one before.' /></div>
</div>

<style>
  .bw { display: flex; flex-direction: column; gap: 18px; padding: 22px 24px 20px; border-radius: var(--lg-r-in); }
  .days { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 10px; }
  .day { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; height: 104px; padding: 0 6px; border-radius: 26px; background: rgba(255, 255, 255, 0.05); transition: background 0.25s, transform 0.28s var(--ease), box-shadow 0.25s; }
  .day.now { box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--ac) 80%, transparent); }
  .day:focus { background: #fff; color: #0a0c14; transform: scale(1.05); box-shadow: 0 10px 30px rgba(0, 0, 0, 0.35); }
  .day:focus .n, .day:focus .v { color: #0a0c14; }
  .n { font-size: 0.95rem; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--dim); }
  .v { font-size: 1.2rem; font-weight: 680; text-align: center; line-height: 1.2; font-variant-numeric: tabular-nums; }
  .v.off { color: var(--dim); font-weight: 560; font-size: 1rem; }
  .foot { display: flex; justify-content: space-between; align-items: center; gap: 18px; flex-wrap: wrap; font-size: 1.1rem; font-weight: 600; padding: 0 6px; }
  .foot :global(.lg-pill) { height: 56px; padding: 0 26px; font-size: 1.1rem; }
  .hint { font-weight: 500; color: var(--dim); font-size: 1rem; padding: 0 6px; }
</style>
