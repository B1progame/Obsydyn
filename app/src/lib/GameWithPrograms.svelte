<script lang="ts">
  // "Programs with this game": programs the person adds by hand, started before or after the game and
  // closed with it. Every entry folds out on a press, so the page stays calm.
  import Row from './Row.svelte'
  import AskText from './AskText.svelte'
  import { toast, pid } from './state.svelte'
  import { askParent } from './parent.svelte'
  import { api, type WithInfo, type WithItem } from './api'
  import { tr, tf, raw } from './lang.svelte'
  import type { Game } from './types'
  let { g }: { g: Game } = $props()

  let info = $state<WithInfo | null>(null)
  let open = $state(-1)
  let argsFor = $state<number | null>(null)
  async function load() {
    const id = g.id
    const v = await api.withGameInfo(id).catch(() => null)
    if (id === g.id) info = v
  }
  $effect(() => { g.id; info = null; open = -1; argsFor = null; load() })

  const plain = (e: WithItem) => ({ path: e.path, args: e.args, after: e.after, close: e.close, on: e.on })
  const DENIED = 'A parent\'s PIN is needed to add a program.'
  async function save(items: ReturnType<typeof plain>[]) {
    const id = g.id
    try { await api.withGameSave(id, items, null) }
    catch (e) {
      // a child's change that adds something: a parent's PIN, asked once
      const pin = String(e) === DENIED ? await askParent('Parent PIN', pid()) : null
      if (pin) await api.withGameSave(id, items, pin).catch(x => toast(tr(String(x))))
      else toast(tr(String(e)))
    }
    await load()
  }
  const change = (i: number, c: Partial<WithItem>) => save(info!.items.map((e, n) => plain(n === i ? { ...e, ...c } : e)))
  function remove(i: number) { open = -1; save(info!.items.filter((_, n) => n !== i).map(plain)) }
  async function add() {
    const path = await api.pickPath(false, tr('Choose a program')).catch(() => null)
    if (!path || !info) return
    open = info.items.length
    await save([...info.items.map(plain), { path, args: '', after: 0, close: true, on: true }])
  }
  // Rocket League without anti-cheat together with the mod: one switch for both
  async function bakkes(on: boolean) {
    const id = g.id
    let path: string | null = null
    if (on && !info?.bakkes?.found) { path = await api.pickPath(false, 'BakkesMod.exe').catch(() => null); if (!path) return }
    try { await api.bakkesSet(id, on, path, null) }
    catch (e) {
      const pin = String(e) === DENIED ? await askParent('Parent PIN', pid()) : null
      if (pin) await api.bakkesSet(id, on, path, pin).catch(x => toast(tr(String(x))))
      else toast(tr(String(e)), 7000)
    }
    await load()
  }
  async function copy(line: string, done = 'Copied. In Steam: the game, Properties, Launch options, paste.') {
    try { await navigator.clipboard.writeText(line); toast(tr(done), 8000) }
    catch { toast(tr('Could not copy.')) }
  }

  const DELAYS = [0, 5, 10, 20, 30, 60, 120]
  const delay = (n: number) => (n === 0 ? tr('Before the game') : tf('{0} seconds after the game has started', n))
  const delays = (cur: number) => (DELAYS.includes(cur) ? DELAYS : [...DELAYS, cur]).map(n => ({ v: String(n), l: delay(n) }))
</script>

{#if info}
  <div class="sub">{tr('Programs with this game')}</div>
  {#if info.bakkes}
    <Row label={tr('Play with BakkesMod')} desc={tr('Starts Rocket League without anti-cheat, then BakkesMod. For training, offline, LAN and replays. Turn it off for online matches.')} kind="toggle" on={info.bakkes.on} onchange={v => bakkes(!!v)} />
    {#if !info.bakkes.found}<Row label="bakkesmod.com" desc={tr('BakkesMod is not on this PC. Get it from bakkesmod.com, then come back.')} kind="button" value="Open" onclick={() => api.openUrl('https://bakkesmod.com').catch(() => {})} />{/if}
    {#if info.bakkes.on && info.bakkes.way === 'epic'}<Row label={tr('One step in the Epic Games Launcher')} desc={tr('Epic takes this only in its own launcher: Library, the three dots at Rocket League, Manage, Launch options, enter -noeac. Remove it there again for online matches.')} />{/if}
  {/if}
  {#if info.anticheat && !info.bakkes?.on}<div class="lead">{tr('This game has anti-cheat. Extra programs can lead to a ban or be blocked online.')}</div>{/if}
  {#each info.items as e, i (e.path + i)}
    <Row label={raw(e.name)} desc={e.missing ? tr('The file is not there any more. The game starts without it.') : delay(e.after)} kind="button" value={open === i ? 'Close' : e.on ? 'On' : 'Off'} onclick={() => (open = open === i ? -1 : i)} />
    {#if open === i}
      <Row label={tr('Start with this game')} desc={raw(e.path)} kind="toggle" on={e.on} onchange={v => change(i, { on: !!v })} />
      <Row label={tr('When it starts')} kind="cycle" value={String(e.after)} options={delays(e.after)} onchange={v => change(i, { after: Number(v) })} />
      <Row label={tr('Close it when the game ends')} desc={tr('Only this program and what it started. It is asked to close first.')} kind="toggle" on={e.close} onchange={v => change(i, { close: !!v })} />
      <Row label={tr('Start options')} desc={e.args ? raw(e.args) : tr('None')} kind="button" value="Change" onclick={() => (argsFor = i)} />
      {#if e.launch_option}
        <Row label={tr('Copy the line for Steam')} desc={tr('When Steam starts this game, Steam has to start the program too: paste the line into the game\'s launch options. It then starts together with the game, and the two settings above do not apply.')} kind="button" value="Copy" onclick={() => copy(e.launch_option!)} />
      {/if}
      {#if e.heroic_value}
        <Row label={tr('Copy the value for Heroic')} desc={tr('Heroic has to start this program: in the game\'s settings under Advanced, add the variable PROTON_REMOTE_DEBUG_CMD and paste this value. It then starts together with the game, and the two settings above do not apply.')} kind="button" value="Copy" onclick={() => copy(e.heroic_value!, 'Copied. In Heroic: the game\'s settings, Advanced, environment variables.')} />
      {/if}
      <Row label={tr('Remove from this game')} desc={tr('The program itself stays on this PC.')} kind="button" danger value="Remove" onclick={() => remove(i)} />
    {/if}
  {/each}
  <!-- RLBot needs the game started by itself; beside a normal start its bots never join -->
  {#if info.bakkes && info.items.some(e => e.on && /rlbot/i.test(e.name))}<div class="lead">{tr('RLBot is not BakkesMod: it starts Rocket League itself, in its own mode. Turn it off here, add it to Obsydyn as its own app and start a match from there.')}</div>{/if}
  <Row label={tr('Add a program')} desc={tr('For example a helper or mod tool. Only what you add here is started.')} kind="button" value="Choose" onclick={add} />
{/if}

{#if argsFor !== null && info?.items[argsFor]}
  <AskText title={tr('Start options')} desc={tr('Passed to the program as they are. Quotes keep words together.')} value={info.items[argsFor].args} raw onsave={v => change(argsFor!, { args: v.trim() })} onclose={() => (argsFor = null)} />
{/if}
