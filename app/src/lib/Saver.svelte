<script lang="ts">
  // The screensaver: one loop at 30 frames a second that only moves and fades. Any press ends it and does nothing else.
  import { onMount, tick as drawn } from 'svelte'
  import { app, closeOv, pv, pbool, pid } from './state.svelte'
  import { backHandlers } from './nav'
  import { getPads } from './padsrc.svelte'
  import { stillHere } from './couch.svelte'
  import { night } from './night.svelte'
  import { locale, raw, tr } from './lang.svelte'
  import { styleNow, saverNow } from './rahmenstate.svelte'
  import { saverEnds, wander, clockPlace, saverDim, stillStep, saverPress } from './savercalc'
  import { shippedFor, shuffle, type SaverPic } from './saverpics'
  import { ownPics } from './ownpics'
  import { hidden } from './libmeta.svelte'
  import { MUSIC_PACKS, resolvePack } from './music'
  import { activeTheme } from './theme'
  import { party } from './chat/web/call/party.svelte'
  import { artUrl } from './art'
  import Logo from './Logo.svelte'
  import Rahmen from './Rahmen.svelte'

  // while the question "who is playing" is up, nobody's own pictures are shown
  const chosen = styleNow()
  const style = app.ov.includes('who') && ['games', 'pictures', 'mine', 'mix'].includes(chosen) ? 'crystal' : chosen
  const flat = !['crystal', 'aurora', 'pictures'].includes(style)
  const still = pv('reduce_motion', 'false') === 'true' || matchMedia('(prefers-reduced-motion: reduce)').matches
  const vol = parseFloat(pv('vol_music', '0.35')) * parseFloat(pv('vol_main', '0.8'))
  const pack = vol > 0 ? MUSIC_PACKS.find(m => m[0] === resolvePack(pv('music_pack', 'aurora'), activeTheme()))?.[1] : ''

  let gone = $state(false)
  let time = $state(''), date = $state('')
  let shots = $state([{ src: '', front: '' }, { src: '', front: '' }]), on = $state(0), title = $state(''), credit = $state('')
  let world: HTMLElement, info = $state<HTMLElement>(), name = $state<HTMLElement>(), gem = $state<HTMLElement>(), turn = $state<HTMLElement>()
  const bands: HTMLElement[] = $state([])
  const backs: HTMLElement[] = $state([])
  const fronts: HTMLElement[] = $state([])

  // the names of the shipped pictures, spelled out so that they are translated
  const titles = (): Record<string, string> => ({
    'Earth at night': tr('Earth at night'),
    'Ringed planet over an ice moon': tr('Ringed planet over an ice moon'),
    'The gem nebula': tr('The gem nebula'),
    'Dunes under two moons': tr('Dunes under two moons'),
    'Glass canyon at dawn': tr('Glass canyon at dawn'),
    'Aurora over a calm sea': tr('Aurora over a calm sea'),
    'Total eclipse over the mountains': tr('Total eclipse over the mountains'),
    'Misty ridges at blue hour': tr('Misty ridges at blue hour'),
    'Tetons over String Lake': tr('Tetons over String Lake'),
    'Heron Pond and the Teton Range': tr('Heron Pond and the Teton Range'),
    'Crater Lake in winter': tr('Crater Lake in winter'),
    'Saturn, backlit by the Sun': tr('Saturn, backlit by the Sun'),
    'Earth from Apollo 17': tr('Earth from Apollo 17'),
    'Arabia and Africa from Apollo 17': tr('Arabia and Africa from Apollo 17'),
    'Aurora from the Space Station': tr('Aurora from the Space Station'),
    'Earth sets behind the Moon': tr('Earth sets behind the Moon'),
    'The Andromeda Galaxy': tr('The Andromeda Galaxy'),
    'Carina Nebula': tr('Carina Nebula'),
    'Jupiter': tr('Jupiter'),
    'Dunes and hills on Mars': tr('Dunes and hills on Mars'),
    'Night pass over the Earth': tr('Night pass over the Earth'),
    'Lava fountain at Kilauea': tr('Lava fountain at Kilauea'),
    'Rainbow over Kilauea': tr('Rainbow over Kilauea'),
    'Milky Way over the desert': tr('Milky Way over the desert'),
    'Glacier and meltwater': tr('Glacier and meltwater'),
    'Evening light in the Alaska Range': tr('Evening light in the Alaska Range'),
  })

  function leave() { stillHere(); closeOv('rahmen') }

  onMount(() => {
    const who = pid(), pages = app.ov.filter(o => o !== 'rahmen').join(), rooms = party.rooms.length, toasts = app.toasts.length
    const born = performance.now()
    let raf = 0, last = 0, shown = -1, clockAt = 0, dead = false
    const stat = { frames: 0, sum: 0, max: 0 }
    if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__saver = stat
    document.body.dataset.noKeys = '1'; document.body.dataset.noPad = '1'
    const before = saverNow()
    ;(document.activeElement as HTMLElement | null)?.blur?.()

    let list: SaverPic[] = []
    async function pictures() {
      const skip = hidden()
      const games: SaverPic[] = style === 'games' || style === 'mix' ? app.games.filter(g => g.installed && !skip.has(g.id))
        .map(g => ({ title: g.title, credit: '', load: async () => g.img?.hero || artUrl(g.scene, g.palette, g.seed, 'full') })) : []
      const mine = style === 'mine' || style === 'mix' ? await ownPics().catch(() => []) : []
      return shuffle([...shippedFor(style), ...games, ...mine])
    }
    async function art(i: number) {
      const p = list[i % list.length]
      const to = i % 2
      const src = await p.load().catch(() => '')
      if (dead || !src) return
      shots[to] = { src, front: p.front ?? '' }
      await drawn(); on = to; title = p.credit ? titles()[p.title] ?? p.title : p.title; credit = p.credit
    }
    if (flat) pictures().then(l => (list = l))

    const clock = () => {
      const d = new Date()
      time = d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
      date = d.toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' })
    }
    clock()

    const at = (el: HTMLElement | undefined, x: number, y: number, more = '') => { if (el) el.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)${more}` }
    const place = (el: HTMLElement, p: ReturnType<typeof clockPlace>) => {
      at(el, 100 + p.x * (1720 - el.offsetWidth) + (still ? 0 : p.dx), 90 + p.y * (900 - el.offsetHeight) + (still ? 0 : p.dy))
      el.style.opacity = String(still ? 1 : p.opacity)
    }
    function frame(now: number) {
      raf = requestAnimationFrame(frame)
      if (now - last < 32.5) return
      last = now
      const t0 = performance.now()
      const real = Math.max(0, (now - born) / 1000)
      let t = real, fade = 1
      if (still) { const s = stillStep(t); t = s.t; fade = s.opacity }
      if (real - clockAt > 5) { clockAt = real; clock() }
      world.style.opacity = String(saverDim(real) * (night() ? 0.6 : 1) * fade * Math.min(1, real / 1.5))
      if (info) place(info, clockPlace(still ? t : real))
      if (style === 'crystal') {
        const w = wander(t)
        at(gem, 80 + w.x * 1340, 40 + w.y * 580)
        if (turn) turn.style.transform = `perspective(1400px) rotateY(${(Math.sin(t / 7) * 42).toFixed(2)}deg) rotateZ(${(Math.sin(t / 13) * 4).toFixed(2)}deg)`
      } else if (style === 'aurora') {
        bands.forEach((b, i) => { const w = wander(t + i * 41, 61 + i * 17, 47 + i * 11); at(b, -700 + w.x * 1500, -120 + w.y * 900, ` rotate(${(-22 + i * 14 + Math.sin(t / (11 + i * 3)) * 9).toFixed(2)}deg)`) })
      } else if (flat && list.length) {
        const n = Math.floor(real / 30)
        if (n !== shown) { shown = n; art(n) }
        // a slow pan and zoom; a front layer moves a little further, which gives depth
        backs.forEach((el, i) => {
          const w = wander(t + i * 37, 97, 131), z = 1.06 + 0.05 * wander(t + i * 23, 71, 71).x
          const x = (w.x - 0.5) * 70, y = (w.y - 0.5) * 40
          at(el, x, y, ` scale(${z.toFixed(4)})`)
          at(fronts[i], x * 2.1, y * 1.6, ` scale(${(z + 0.045).toFixed(4)})`)
        })
        if (name) place(name, clockPlace(real + 180))
      }
      const work = performance.now() - t0
      stat.frames++; stat.sum += work; stat.max = Math.max(stat.max, work)
    }
    raf = requestAnimationFrame(frame)

    // the first press of anything only ends the saver; it closes when that press is over
    let start: [number, number] | null = null
    const press = saverPress(() => (gone = true), leave, f => setTimeout(f, 0))
    const eat = (e: Event) => { e.preventDefault(); e.stopImmediatePropagation() }
    const keydown = (e: Event) => { eat(e); press.keydown(e) }
    const keyup = (e: Event) => { eat(e); press.keyup() }
    const click = keyup
    const move = (e: Event) => { const p = e as PointerEvent; start ??= [p.clientX, p.clientY]; if (Math.hypot(p.clientX - start[0], p.clientY - start[1]) > 8) leave() }
    const wheel = (e: Event) => { eat(e); leave() }
    const heard: [string, EventListener][] = [['keydown', keydown], ['keyup', keyup], ['pointerdown', keydown], ['click', click], ['contextmenu', click], ['pointermove', move], ['wheel', wheel]]
    for (const [n, f] of heard) window.addEventListener(n, f, { capture: true, passive: false })
    let armed = false
    const watch = setInterval(() => {
      const held = getPads().some(p => p.buttons.some(b => b.pressed) || p.axes.some(a => Math.abs(a) > 0.5))
      if (!held) armed = true
      if (armed && held) gone = true
      else if (armed && gone && !press.down()) leave()
      // a call, an invitation, a game, a question or a message: it makes room
      else if (saverEnds(before, saverNow()) || app.ov.filter(o => o !== 'rahmen').join() !== pages || pid() !== who || party.rooms.length > rooms || app.toasts.length > toasts) leave()
    }, 60)
    backHandlers.rahmen = leave
    return () => {
      dead = true
      cancelAnimationFrame(raf); clearInterval(watch)
      for (const [n, f] of heard) window.removeEventListener(n, f, { capture: true })
      delete document.body.dataset.noKeys; delete document.body.dataset.noPad
      delete backHandlers.rahmen
    }
  })
</script>

<div class="saver" class:gone data-ov role="dialog" aria-modal="true" aria-label="Screensaver">
  <div class="world" bind:this={world}>
    {#if style === 'pictures'}
      <Rahmen passive />
    {:else if style === 'crystal'}
      <div class="gem" bind:this={gem}><div class="halo"></div><div class="turn" bind:this={turn}><Logo size={300} glow /></div></div>
    {:else if style === 'aurora'}
      {#each [0, 1, 2, 3] as i (i)}<div class="band b{i}" bind:this={bands[i]}></div>{/each}
    {:else}
      {#each shots as s, i (i)}
        <div class="shot" class:on={on === i && !!s.src}>
          <div class="pan" bind:this={backs[i]}>{#if s.src}<img src={s.src} alt="" />{/if}</div>
          <div class="pan" bind:this={fronts[i]}>{#if s.front}<img src={s.front} alt="" />{/if}</div>
        </div>
      {/each}
      <div class="name" bind:this={name} class:hide={!pbool('saver_credit', true)}><span>{raw(title)}</span>{#if credit}<small>{raw(credit)}</small>{/if}</div>
      {#if style === 'mine' && !title}<div class="none">No pictures of your own yet. Add them in Settings, Appearance.</div>{/if}
    {/if}
    {#if pbool('frame_clock', true) || pbool('saver_date', true) || (pbool('saver_song', false) && pack)}
      <div class="info" bind:this={info}>
        {#if pbool('frame_clock', true)}<div class="time">{raw(time)}</div>{/if}
        {#if pbool('saver_date', true)}<div class="date">{raw(date)}</div>{/if}
        {#if pbool('saver_song', false) && pack}<div class="date">{pack}</div>{/if}
      </div>
    {/if}
  </div>
  <button class="catch" data-f data-default aria-label="End the screensaver"></button>
</div>

<style>
  .saver { position: absolute; inset: 0; z-index: 8000; background: #000; overflow: hidden; cursor: none; }
  .gone { opacity: 0; }
  .world { position: absolute; inset: 0; opacity: 0; }
  .gem, .info, .name { position: absolute; left: 0; top: 0; }
  .info, .name { text-shadow: 0 1px 14px rgba(0, 0, 0, 0.9); }
  .gem { width: 420px; height: 420px; display: grid; place-items: center; }
  .halo { position: absolute; inset: -90px; border-radius: 50%; background: radial-gradient(closest-side, rgba(122, 140, 255, 0.17), rgba(150, 80, 230, 0.07) 55%, transparent); }
  .turn { opacity: 0.75; }
  .band { position: absolute; left: 0; top: 0; width: 1900px; height: 340px; border-radius: 50%; background: radial-gradient(closest-side, var(--l), transparent); }
  .b0 { --l: rgba(60, 220, 170, 0.3); } .b1 { --l: rgba(70, 130, 255, 0.26); } .b2 { --l: rgba(160, 90, 240, 0.22); } .b3 { --l: rgba(40, 190, 230, 0.2); }
  .shot { position: absolute; inset: 0; opacity: 0; transition: opacity 3s ease-in-out; }
  .shot.on { opacity: 0.6; }
  .pan { position: absolute; inset: 0; }
  img { width: 100%; height: 100%; object-fit: cover; }
  .name { display: flex; flex-direction: column; gap: 4px; font-size: 1.25rem; font-weight: 600; color: rgba(255, 255, 255, 0.55); white-space: nowrap; max-width: 900px; }
  .name small { font-size: 0.875rem; font-weight: 500; opacity: 0.8; }
  .hide { visibility: hidden; }
  .none { position: absolute; left: 0; right: 0; top: 46%; text-align: center; font-size: 1.25rem; color: rgba(255, 255, 255, 0.5); }
  .info { color: rgba(255, 255, 255, 0.6); white-space: nowrap; }
  .time { font-size: 4rem; font-weight: 250; line-height: 1.05; font-variant-numeric: tabular-nums; }
  .date { font-size: 1.125rem; opacity: 0.75; }
  .catch { position: absolute; inset: 0; width: 100%; background: transparent; border: 0; outline: none; box-shadow: none; cursor: none; }
</style>
