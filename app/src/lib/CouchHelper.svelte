<script lang="ts">
  // Couch co-op: every connected controller, who holds it, and how to tell them apart.
  import Icon from './Icon.svelte'
  import { onMount } from 'svelte'
  import Sheet from './Sheet.svelte'
  import Row from './Row.svelte'
  import { app, closeOv, toast, pv, setP, pid, profile } from './state.svelte'
  import { backHandlers } from './nav'
  import { api } from './api'
  import { tr, tf, raw } from './lang.svelte'
  import { pairs } from './Opt'
  import { getPads, type MergedPad } from './padsrc.svelte'
  import { players } from './players.svelte'
  import { MAX_PLAYERS, couchKey, padKeys, parseCouch, assign, toPlayers, type CouchSeat } from './padcouch'

  let pads = $state.raw<MergedPad[]>([])
  let down = $state.raw<number[]>([])
  let found = $state(-1)
  let finding = $state(false)
  let armed = false
  let deadline = 0
  let game = $state('')
  let list = $state.raw<CouchSeat[]>([])
  let loaded = false

  const keys = $derived(padKeys(pads))
  const games = $derived([...app.games].filter(g => g.installed).sort((a, b) => a.title.localeCompare(b.title)).slice(0, 80))
  const people = $derived(app.profiles.filter(p => p.kind.kind === 'full'))
  const nums = pairs([['0', 'Not playing'], ...Array.from({ length: MAX_PLAYERS }, (_, i) => [String(i + 1), tf('Player {0}', i + 1)] as [string, string])])

  /** what is in use right now, as a note that can be saved */
  function current(): CouchSeat[] {
    let l: CouchSeat[] = []
    const k = padKeys(getPads())
    const me = profile()
    const owner = k.get(players.owner)
    if (owner) l = assign(l, { key: owner, player: 1, id: me?.id ?? null, name: me?.name ?? '' })
    players.seats.forEach((s, i) => { const key = k.get(s.pad); if (key && i + 2 <= MAX_PLAYERS) l = assign(l, { key, player: i + 2, id: s.id, name: s.name }) })
    return l
  }
  function use(l: CouchSeat[]) {
    list = l
    const r = toPlayers(l, getPads())
    players.owner = r.owner
    players.seats = r.seats
  }
  function pickGame(id: string) {
    game = id
    const saved = id ? parseCouch(pv(couchKey(id))) : []
    if (saved.length) use(saved)
    else if (id && list.length) setP(couchKey(id), JSON.stringify(list))
  }
  function change(key: string, player: number, id: number | null, name: string) {
    // taking a pad out keeps the other players as they are
    use(player ? assign(list, { key, player, id, name }) : list.filter(s => s.key !== key))
    if (game) setP(couchKey(game), list.length ? JSON.stringify(list) : '')
  }
  const personValue = (s?: CouchSeat) => (s?.id == null ? 'guest' : String(s.id))
  function setPerson(key: string, s: CouchSeat, v: string) {
    const p = people.find(x => String(x.id) === v)
    change(key, s.player, p?.id ?? null, p?.name ?? tr('Guest'))
  }

  async function vibrate(p: MergedPad) {
    const act = (p as any).vibrationActuator ?? (navigator.getGamepads?.()[p.index] as any)?.vibrationActuator
    try {
      if (act?.playEffect) { await act.playEffect('dual-rumble', { duration: 450, strongMagnitude: 0.8, weakMagnitude: 0.5 }); return }
    } catch { /* this pad refuses: try the app's own way below */ }
    // the app's own rumble reaches every pad at once, so it only says something when there is one
    if ((p.src === 'hid' || pads.length === 1) && await api.padRumble(0.8, 0.5, 450).catch(() => false)) return
    toast('This controller cannot vibrate from here. Use Find by button press.')
  }
  function find() {
    finding = true; found = -1; armed = false
    app.padTest = true
    deadline = performance.now() + 12000
  }

  onMount(() => {
    let raf = 0
    let ids = ''
    const loop = (t: number) => {
      const l = getPads()
      const now = l.map(p => p.index + p.id).join('|')
      if (now !== ids) { ids = now; pads = l; if (!loaded && l.length) { loaded = true; list = current() } else if (game) use(parseCouch(pv(couchKey(game)))) }
      const d = l.filter(p => p.buttons.some(b => b?.pressed)).map(p => p.index)
      if (d.join() !== down.join()) down = d
      if (finding) {
        if (!armed) armed = !d.length
        else if (d.length) { found = d[0]; finding = false }
        else if (t > deadline) finding = false
      } else if (app.padTest && !d.length) app.padTest = false // everything let go: the pad steers again
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => { cancelAnimationFrame(raf); app.padTest = false }
  })
  $effect(() => { backHandlers.couch = () => { if (finding) finding = false; else closeOv('couch') }; return () => { delete backHandlers.couch } })
</script>

<Sheet eyebrow="Couch co-op" title="Who holds which controller?" sub="Give each controller a player. Press a button on one and its card lights up.">
  {#snippet mark()}<Icon name="pad" size={54} />{/snippet}
  {#snippet children()}
    <div class="list scroll">
      <Row label="Remember for" desc="Choose a game and Obsydyn sets the players again when you start it" kind="cycle" value={game} options={pairs([['', tr('Only for now')], ...games.map(g => [g.id, g.title] as [string, string])])} onchange={v => pickGame(String(v))} />
      {#each pads as p, i (p.index)}
        {@const key = keys.get(p.index) ?? ''}
        {@const seat = list.find(s => s.key === key)}
        <div class="pad lg-inset" class:on={down.includes(p.index) || found === p.index}>
          <Row label={tf('Controller {0}', i + 1)} desc={raw(p.id.replace(/\s*\(.*$/, ''))} kind="cycle" value={String(seat?.player ?? 0)} options={nums} onchange={v => change(key, Number(v), seat?.id ?? (Number(v) === 1 ? pid() : null), seat?.name ?? (Number(v) === 1 ? profile()?.name ?? '' : tr('Guest')))} />
          {#if seat}
            <Row label="Played by" kind="cycle" value={personValue(seat)} options={pairs([['guest', 'Guest'], ...people.map(x => [String(x.id), raw(x.name)] as [string, string])])} onchange={v => setPerson(key, seat, String(v))} />
          {/if}
          <Row label="Find this controller" kind="button" value="Vibrate" onclick={() => vibrate(p)} />
        </div>
      {:else}
        <p>No controller is connected. Connect one with a cable or over Bluetooth.</p>
      {/each}
      <p class="note">Games number the controllers themselves. Obsydyn cannot change that order, it only remembers who holds which one. Two controllers of the same model can swap after reconnecting, so check them with Vibrate.</p>
      <p class="note">Obsydyn does not split game windows. Running a game twice would mean working around store protection or anti-cheat, so use the split screen the game has itself.</p>
    </div>
  {/snippet}
  {#snippet actions()}
    <button class="lg-pill pri" data-f data-default onclick={find}>{finding ? 'Press any button now' : 'Find by button press'}</button>
    <button class="lg-pill quiet" data-f onclick={() => closeOv('couch')}>Done</button>
  {/snippet}
</Sheet>

<style>
  .list { display: flex; flex-direction: column; gap: 10px; max-height: min(520px, 561.6px); overflow: hidden auto; scrollbar-width: none; padding: 6px; margin: -6px; }
  .pad { border-radius: 30px; padding: 6px; transition: box-shadow 0.2s; flex: none; }
  .pad.on { box-shadow: 0 0 0 2px var(--ac); }
  .note { margin: 4px 12px 0; font-size: 0.9375rem; line-height: 1.45; color: var(--faint); }
</style>
