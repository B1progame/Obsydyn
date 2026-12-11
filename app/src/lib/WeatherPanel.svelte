<script lang="ts">
  // The weather for the chosen city: now, the next hours and the next days. Also where the city is picked.
  import Icon from './Icon.svelte'
  import Keys from './Keys.svelte'
  import TextCaret from './TextCaret.svelte'
  import { app, closeOv } from './state.svelte'
  import { backHandlers, focusFirst } from './nav'
  import { wx, city, deg, wind, sky, loadWeather, findCity, setCity, type City } from './weather.svelte'
  import { locale } from './lang.svelte'
  import { tick } from 'svelte'

  let picking = $state(!city())
  let typed = $state('')
  let found = $state<City[] | null>(null)
  let busy = $state(false), failed = $state(false)
  const c = $derived(city())
  const w = $derived(wx.now)
  const lo = $derived(w ? Math.min(...w.days.map(d => d.min)) : 0), hi = $derived(w ? Math.max(...w.days.map(d => d.max)) : 1)
  $effect(() => { if (!picking) loadWeather() })
  function back() { if (picking && c) show(false); else closeOv('weather') }
  function show(p: boolean) { picking = p; found = null; typed = ''; tick().then(() => focusFirst()) }
  $effect(() => { backHandlers.weather = back; return () => { delete backHandlers.weather } })
  async function search() {
    const q = typed.trim(); if (q.length < 2 || busy) return
    busy = true; failed = false
    try { found = await findCity(q) } catch { failed = true }
    busy = false; tick().then(() => focusFirst('.hit'))
  }
  async function pick(p: City) { await setCity(p); show(false) }
  const hour = (at: number) => new Date(at * 1000).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })
  const day = (at: number, i: number) => i === 0 ? 'Today' : new Date(at * 1000).toLocaleDateString(locale(), { weekday: 'long', timeZone: 'UTC' })
</script>

<div class="wx" data-ov>
  <div class="panel">
    {#if picking}
      <div class="h2">Your city</div>
      <div class="muted">For the weather on Home. Only the city's position is sent to the weather service, nothing about you.</div>
      <div class="field"><TextCaret value={typed} placeholder="Type a city" /></div>
      <Keys bind:value={typed} onenter={search} max={60} />
      {#if found}
        <div class="list">{#each found as p}<button class="hit plain" data-f data-raw onclick={() => pick(p)}><b>{p.name}</b><span>{p.region}</span></button>{:else}<div class="muted">No city found with that name.</div>{/each}</div>
      {/if}
      {#if failed}<div class="muted">The weather service could not be reached.</div>{/if}
      <div class="acts"><button class="btn sm" data-f onclick={back}>Cancel</button><button class="btn sm primary" data-f data-default onclick={search}>{busy ? 'Searching…' : 'Search'}</button></div>
    {:else}
      {#if w}
        {@const s = sky(w.code, w.day)}
        <div class="now">
          <span class="big"><Icon name={s.icon} size={104} sw={1.1} /></span>
          <div class="t" data-raw>{deg(w.temp)}</div>
          <div class="tx"><div class="h2">{s.text}</div><div class="muted" data-raw>{c?.name}</div></div>
          <dl>
            <div><dt>Feels like</dt><dd>{deg(w.feels)}</dd></div><div><dt>Wind</dt><dd>{wind(w.wind)}</dd></div>
            <div><dt>Humidity</dt><dd>{w.humidity}%</dd></div><div><dt>Sunset</dt><dd>{w.sunset}</dd></div>
          </dl>
        </div>
        <div class="hours">
          {#each w.hours.filter((_, i) => i % 3 === 0).slice(0, 8) as h, i}
            <div><span class="muted">{i === 0 ? 'Now' : hour(h.at)}</span><Icon name={sky(h.code, h.day).icon} size={34} /><b>{deg(h.temp)}</b><span class="r" class:no={h.rain < 10}>{h.rain}%</span></div>
          {/each}
        </div>
        <div class="days">
          {#each w.days as d, i}
            <div class="d"><b>{day(d.at, i)}</b><Icon name={sky(d.code).icon} size={28} /><span class="r" class:no={d.rain < 10}>{d.rain}%</span>
              <span class="lo">{deg(d.min)}</span><span class="bar"><i style:left="{((d.min - lo) / (hi - lo || 1)) * 100}%" style:right="{((hi - d.max) / (hi - lo || 1)) * 100}%"></i></span><span>{deg(d.max)}</span></div>
          {/each}
        </div>
      {:else}
        <div class="h2" data-raw>{c?.name}</div>
        <div class="muted">{app.offline ? 'Offline. The weather needs the internet.' : wx.failed ? 'The weather service could not be reached.' : 'Looking at the sky…'}</div>
      {/if}
      <div class="acts"><span class="muted src">Weather data by Open-Meteo.com</span><button class="btn sm" data-f onclick={() => show(true)}>Change city</button><button class="btn sm primary" data-f data-default onclick={back}>Close</button></div>
    {/if}
  </div>
</div>

<style>
  .wx { position: absolute; inset: 0; z-index: 70; display: grid; place-items: center; background: rgba(4, 5, 10, 0.72); backdrop-filter: blur(22px); animation: in 0.3s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .panel { width: 1080px; max-height: 1000px; padding: 48px 54px 40px; border-radius: 40px; display: flex; flex-direction: column; gap: 14px; background: linear-gradient(180deg, #1b1f2d, #12141e); box-shadow: 0 40px 120px rgba(0, 0, 0, 0.6); animation: up 0.45s var(--ease); }
  @keyframes up { from { transform: translateY(26px); opacity: 0; } }
  .muted { font-size: 1.125rem; }
  .now { display: flex; align-items: center; gap: 28px; }
  .big { color: color-mix(in srgb, var(--ac) 60%, #fff); display: grid; }
  .t { font-size: 6rem; font-weight: 250; letter-spacing: -0.05em; line-height: 1; }
  .tx { flex: 1; }
  .now .h2 { font-size: 1.875rem; }
  dl { display: grid; grid-template-columns: auto auto; gap: 12px 40px; }
  dt { font-size: 1rem; color: var(--dim); } dd { font-size: 1.25rem; font-weight: 650; }
  .hours { display: grid; grid-template-columns: repeat(8, 1fr); margin: 26px -10px 14px; }
  .hours > div { display: flex; flex-direction: column; align-items: center; gap: 10px; } .hours b { font-size: 1.375rem; font-weight: 650; } .hours .muted { font-size: 1.0625rem; }
  .r { font-size: 1rem; font-weight: 600; color: var(--ac); } .r.no { visibility: hidden; }
  .d { display: grid; grid-template-columns: 200px 40px 70px 60px 1fr 60px; align-items: center; gap: 14px; height: 54px; font-size: 1.1875rem; font-weight: 600; }
  .d + .d { border-top: 1px solid rgba(255, 255, 255, 0.07); } .d > span:last-child { text-align: right; } .lo { color: var(--dim); text-align: right; }
  .bar { position: relative; height: 6px; border-radius: 3px; background: rgba(255, 255, 255, 0.08); } .bar i { position: absolute; top: 0; bottom: 0; border-radius: 3px; background: linear-gradient(90deg, color-mix(in srgb, var(--ac) 55%, transparent), var(--ac)); }
  .acts { display: flex; justify-content: flex-end; align-items: center; gap: 12px; margin-top: 14px; } .src { margin-right: auto; font-size: 1rem; }
  .field { min-height: 72px; padding: 0 26px; border-radius: 24px; background: rgba(255, 255, 255, 0.07); display: flex; align-items: center; font-size: 1.5rem; margin-top: 8px; }
  .list { display: flex; flex-direction: column; } .hit { display: flex; align-items: baseline; gap: 16px; padding: 15px 22px; border-radius: 20px; text-align: left; font-size: 1.25rem; } .hit b { font-weight: 650; } .hit span { color: var(--dim); font-size: 1.125rem; }
  .hit:focus { background: #f3f5fc; color: #0a0c14; } .hit:focus span { color: rgba(10, 12, 20, 0.62); }
</style>
