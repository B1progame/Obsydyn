<script lang="ts">
  // The frame itself. Two picture layers and one timer: nothing moves but the slow cross fade.
  import { onMount } from 'svelte'
  import { app, closeOv, pv, pid, topOv } from './state.svelte'
  import { api } from './api'
  import { backHandlers, focusFirst } from './nav'
  import { getPads } from './padsrc.svelte'
  import { stillHere } from './couch.svelte'
  import { night } from './night.svelte'
  import { artUrl } from './art'
  import { locale, raw } from './lang.svelte'
  import { mayShow, playlist } from './framecalc'
  import { hidden } from './libmeta.svelte'
  import { owners, viewer, frameBusy } from './rahmenstate.svelte'
  import type { Game } from './types'

  // passive: shown inside the screensaver, which does the clock and takes every press itself.
  // source: pictures handed in by the screensaver instead of the screenshots and game art.
  let { passive = false, source }: { passive?: boolean; source?: () => Promise<{ title: string; load: () => Promise<string> }[]> } = $props()

  type Pic = { title: string; load: () => Promise<string> }
  const HOLD = 14000
  let layers = $state(['', ''])
  let front = $state(0)
  let title = $state('')
  let time = $state('')
  let gone = $state(false)
  const still = $derived(pv('reduce_motion', 'false') === 'true' || matchMedia('(prefers-reduced-motion: reduce)').matches)

  const steamHero = (g: Game) => (g.source === 'steam' && g.native_id ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${g.native_id}/library_hero.jpg` : '')
  const loads = (src: string) => new Promise<boolean>(res => { const i = new Image(); i.onload = () => res(i.naturalWidth > 0); i.onerror = () => res(false); i.src = src })
  const artOf = (g: Game): Pic => ({
    title: g.title,
    load: async () => {
      for (const u of [g.img?.hero, steamHero(g)]) if (u && (await loads(u))) return u
      return artUrl(g.scene, g.palette, g.seed, 'full')
    },
  })

  async function pictures(): Promise<Pic[]> {
    const who = viewer(), own = owners()
    const shots = (await api.listScreenshots().catch(() => [])).filter(s => mayShow(s.path, own, who))
    // app.games is already what this profile's age limit lets it see
    const skip = hidden()
    return playlist<Pic>(
      shots.map(s => ({ title: s.title, load: () => api.screenshotImage(s.path).catch(() => s.thumb) })),
      app.games.filter(g => g.installed && !skip.has(g.id)).map(artOf))
  }

  function leave() { stillHere(); closeOv('rahmen') }

  onMount(() => {
    const who = pid()
    let round = 0
    let list: Pic[] = [], at = 0, next: ReturnType<typeof setTimeout>, dead = false
    const tick = () => (time = new Date().toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }))
    tick()
    async function show() {
      if (dead) return
      const run = ++round
      const p = list[at++ % list.length]
      const src = p && (await p.load())
      if (src && !dead && (await loads(src)) && run === round) {
        const to = 1 - front
        layers[to] = src
        front = to
        title = p.title
      }
      if (!dead && run === round) next = setTimeout(show, src ? HOLD : 500)
    }
    const stopPictures = () => { dead = true; clearTimeout(next) }
    ;(source ?? pictures)().then(l => { list = l; show() })
    if (passive) return stopPictures

    // the arrows walk through the pictures; only Back or the confirm button closes the frame
    function step(d: number) {
      if (!list.length) return
      clearTimeout(next)
      at = (((at - 1 + d) % list.length) + list.length) % list.length
      show()
    }
    const key = (e: KeyboardEvent) => {
      e.preventDefault(); e.stopPropagation()
      if (['Escape', 'Backspace', 'Enter', ' '].includes(e.key)) { if (!e.repeat) leave() }
      else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') step(1)
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') step(-1)
    }
    let wheeled = 0
    const wheel = (e: WheelEvent) => { const t = performance.now(); if (t - wheeled > 400) { wheeled = t; step(e.deltaY + e.deltaX > 0 ? 1 : -1) } }
    window.addEventListener('keydown', key, true)
    window.addEventListener('wheel', wheel, { capture: true, passive: true })
    let pushed = 0
    const watch = setInterval(() => {
      const pads = getPads()
      // D-pad or left stick: one picture per push
      const dir = pads.some(p => p.buttons[15]?.pressed || p.buttons[13]?.pressed || p.axes[0] > 0.6 || p.axes[1] > 0.6) ? 1
        : pads.some(p => p.buttons[14]?.pressed || p.buttons[12]?.pressed || p.axes[0] < -0.6 || p.axes[1] < -0.6) ? -1 : 0
      if (dir && dir !== pushed) step(dir)
      pushed = dir
      // A or B: the pictures go at once, the layer itself stays until the button is up, so the press reaches nothing below
      const held = pads.some(p => p.buttons[0]?.pressed || p.buttons[1]?.pressed)
      if (held) gone = true
      else if (gone) leave()
      else if (frameBusy() || topOv() !== 'rahmen' || pid() !== who) leave()
    }, 60)
    const clock = setInterval(tick, 10000)
    backHandlers.rahmen = leave
    setTimeout(() => focusFirst(), 50)
    return () => {
      dead = true
      clearTimeout(next); clearInterval(watch); clearInterval(clock)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('wheel', wheel, { capture: true })
      delete backHandlers.rahmen
    }
  })
</script>

<div class="frame" class:gone class:still class:night={night()} data-ov>
  {#each layers as src, i (i)}
    <div class="layer" class:on={front === i && !!src}>
      {#if src}<img class="back" {src} alt="" /><img class="pic" {src} alt="" />{/if}
    </div>
  {/each}
  {#if !passive}
  <div class="foot">
    <span class="name">{raw(title)}</span>
    {#if pv('frame_clock', 'true') === 'true'}<span class="time">{raw(time)}</span>{/if}
  </div>
  <button class="catch" data-f data-default aria-label="Close the picture frame" onclick={leave}></button>
  {/if}
</div>

<style>
  .frame { position: absolute; inset: 0; z-index: 8000; background: #030304; overflow: hidden; cursor: none; }
  .gone { opacity: 0; }
  .layer { position: absolute; inset: 0; opacity: 0; transition: opacity 2.6s ease-in-out; }
  .layer.on { opacity: 1; }
  .still .layer { transition: none; }
  img { position: absolute; inset: 0; width: 100%; height: 100%; }
  /* a picture of another shape sits whole on a dim copy of itself; no blur, that would cost the graphics card */
  .back { object-fit: cover; opacity: 0.18; }
  .pic { object-fit: contain; }
  .night .layer.on { opacity: 0.45; }
  .foot { position: absolute; left: 0; right: 0; bottom: 0; display: flex; align-items: flex-end; justify-content: space-between; gap: 40px; padding: 90px 72px 52px; background: linear-gradient(transparent, rgba(0, 0, 0, 0.6)); color: rgba(255, 255, 255, 0.85); }
  .name { font-size: 1.25rem; font-weight: 600; opacity: 0.7; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .time { font-size: 4rem; font-weight: 300; font-variant-numeric: tabular-nums; line-height: 1; margin-left: auto; }
  .night .foot { color: rgba(255, 214, 170, 0.6); }
  .catch { position: absolute; inset: 0; width: 100%; background: transparent; border: 0; outline: none; box-shadow: none; cursor: none; }
</style>
