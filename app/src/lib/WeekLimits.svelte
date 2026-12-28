<script module lang="ts">
  import { api } from './api'
  import { app, pid as pidNow, toast } from './state.svelte'
  import { askParent as ask, lockText } from './parent.svelte'

  /** The switch "a time for each weekday". Turning it on keeps today's rule: every day starts with the daily limit it had. */
  export async function switchWeek(on: boolean): Promise<boolean> {
    const me = pidNow()
    const pin = await ask('Parent PIN', me)
    if (pin === null) return false
    const q = pin || undefined
    const put = async (k: string, v: string) => {
      const r = await api.familySet(me, k, v, q)
      if (!r.ok) { toast(lockText(r) || 'Wrong PIN'); return false }
      app.ps[k] = v
      return true
    }
    if (on) {
      const flat = app.ps.limit && app.ps.limit !== 'off' ? app.ps.limit : 'off'
      for (let d = 0; d < 7; d++) if (!app.ps['limit_d' + d]) { if (!(await put('limit_d' + d, flat))) return false }
    }
    return put('limit_wd', String(on))
  }
</script>

<script lang="ts">
  import HintText from './HintText.svelte'
  // Family: a time limit for every weekday of the signed-in profile, for example more on the weekend. Press a day to
  // go to the next value, Y goes back. The app keeps the limits and checks today's one when a game starts and while
  // it runs (familyx.rs). Changes need the parent PIN, like every family setting.
  import { onMount } from 'svelte'
  import { pid, pv } from './state.svelte'
  import { famSet } from './parent.svelte'
  import { fam, refreshFam } from './playing.svelte'
  import { tr, tf, locale } from './lang.svelte'
  import { span } from './pcapps.svelte'

  /** "" no limit that day, "0" no play, else minutes. */
  const STEPS = ['', '0', '30', '60', '90', '120', '180', '240', '300']
  onMount(() => { refreshFam() })

  const value = (d: number) => pv('limit_d' + d, '')
  const idx = (d: number) => { const i = STEPS.indexOf(value(d) === 'off' ? '' : value(d)); return i < 0 ? 0 : i }
  async function step(d: number, by: number) {
    const next = STEPS[(idx(d) + by + STEPS.length) % STEPS.length]
    await famSet(pid(), 'limit_d' + d, next === '' ? 'off' : next)
    refreshFam()
  }
  const label = (v: string) => (v === '' || v === 'off' ? tr('No limit') : v === '0' ? tr('No play') : span(parseInt(v) * 60))
  const day = (d: number) => new Date(2024, 0, 1 + d).toLocaleDateString(locale(), { weekday: 'short' })
  const left = $derived(fam.limit === null ? null : Math.max(0, fam.limit + fam.bonus - fam.used))
</script>

<div class="wk lg-inset" role="group" aria-label={tr('Time limit for each weekday')}>
  <div class="days">
    {#each [0, 1, 2, 3, 4, 5, 6] as d}
      <button class="day plain" class:now={d === fam.weekday} data-f onclick={() => step(d, 1)} onoptions={() => step(d, -1)} aria-label="{new Date(2024, 0, 1 + d).toLocaleDateString(locale(), { weekday: 'long' })}: {label(value(d))}">
        <span class="n">{day(d)}</span>
        <span class="v" class:off={value(d) === '' || value(d) === 'off'}>{label(value(d))}</span>
      </button>
    {/each}
  </div>
  <div class="foot">
    {#if left !== null}{tf('Today: {0} left', span(left) || tr('no time'))}{:else}{tr('Today has no limit.')}{/if}
    <span class="hint"><HintText text='Press a day for the next time, [y] for the one before.' /></span>
  </div>
</div>

<style>
  .wk { display: flex; flex-direction: column; gap: 18px; padding: 22px 24px 20px; border-radius: var(--lg-r-in); }
  .days { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 10px; }
  .day { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; height: 112px; padding: 0 6px; border-radius: 26px; background: rgba(255, 255, 255, 0.05); transition: background 0.25s, transform 0.28s var(--ease), box-shadow 0.25s; }
  .day.now { box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--ac) 80%, transparent); }
  .day:focus { background: #fff; color: #0a0c14; transform: scale(1.05); box-shadow: 0 10px 30px rgba(0, 0, 0, 0.35); }
  .day:focus .n, .day:focus .v { color: #0a0c14; }
  .n { font-size: 0.95rem; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--dim); }
  .v { font-size: 1.15rem; font-weight: 680; text-align: center; line-height: 1.2; font-variant-numeric: tabular-nums; }
  .v.off { color: var(--dim); font-weight: 560; }
  .foot { display: flex; justify-content: space-between; gap: 18px; flex-wrap: wrap; font-size: 1.1rem; font-weight: 600; padding: 0 6px; }
  .hint { font-weight: 500; color: var(--dim); font-size: 1rem; }
</style>
