<script lang="ts">
  import HintText from './HintText.svelte'
  import { untrack } from 'svelte'
  import TextCaret from './TextCaret.svelte'
  import Icon from './Icon.svelte'
  import { tr, tf, raw } from './lang.svelte'
  import Keys from './Keys.svelte'
  import Pin from './Pin.svelte'
  import { app, profile, chooseProfile, addProfile, closeOv, openOv, toast, gbool, pid, gs, setG, loadAccountsLater } from './state.svelte'
  import { adults, roleOf, acct, loadAccounts } from './roles.svelte'
  import { api } from './api'
  import { backHandlers, focusFirst } from './nav'
  import Avatar from './Avatar.svelte'
  import AvatarPicker from './AvatarPicker.svelte'
  import { t } from './i18n'
  import ParentPick from './ParentPick.svelte'
  import { askOwn, askParent, lockText } from './parent.svelte'
  import { askSwitch, sw } from './switcher.svelte'
  import { bootAfterPick } from './start.svelte'
  import { playerColor } from './playerlook'

  let mode = $state<'pick' | 'add' | 'pin' | 'menu' | 'setpin' | 'remove' | 'removepin' | 'locked'>('pick')
  let guest = $state(false)
  // a new profile is an adult unless it is made a child; a child gets the adult who adds it as its parent
  let kidNew = $state(false)
  let kidParents = $state<number[]>([])
  async function toggleKid() {
    kidNew = !kidNew
    if (!kidNew) return
    await loadAccounts()
    const first = roleOf(pid()) === 'adult' ? pid() : acct.admin
    kidParents = first ? [first] : []
  }
  let name = $state('')
  let target = $state(-1)
  // a new profile starts with a random drawn picture; Picture changes it
  const randomPic = () => 'a' + String(1 + Math.floor(Math.random() * 120)).padStart(3, '0')
  let pic = $state(randomPic())
  let picking = $state<'new' | number | null>(null)
  let pinCmp: ReturnType<typeof Pin> | undefined = $state()

  const isGuest = (i: number) => app.profiles[i].kind.kind === 'guest'
  const temp = (i: number) => { const k = app.profiles[i].kind; return k.kind === 'guest' && k.temporary }

  async function pick(i: number) {
    // a game is still running: close it cleanly first (or stay)
    if (app.profiles[i].id !== pid() && app.running.length && !gbool('allow_switch') && !(await askSwitch(app.profiles[i].id))) return
    if (app.profiles[i].pin === 'locked') { target = i; unlocking = null; mode = 'locked'; setTimeout(() => focusFirst(), 60); return }
    if (app.profiles[i].pin) { target = i; mode = 'pin'; return }
    await go(i)
  }
  async function go(i: number, pin?: string) { const r = await chooseProfile(i, pin); if (r.ok) { app.mustPick = false; closeOv('who'); toHome(); bootAfterPick() } return r }
  // closing the picker gives the focus back to what opened it (perhaps a game): the new player starts on Home instead
  const toHome = () => setTimeout(() => { if (!app.ov.length) focusFirst('.tiles .tile.home') }, 90)
  // a PIN lost in a restore: an adult enters their own PIN, then the new one is chosen
  let unlocking = $state<string | null>(null)
  async function unlock() {
    const adult = await askParent('PIN of an adult', app.profiles[target].id!)
    if (adult) unlocking = adult
  }
  async function setNew(code: string) {
    const p = app.profiles[target]
    const r = await api.pinSet(p.id!, code, unlocking!)
    if (!r.ok) { toast(lockText(r) || 'Wrong PIN'); return }
    p.pin = 'set'; unlocking = null; mode = 'pick'; toast('PIN set')
  }
  let pinNote = $state('')
  // the Rust side counts the wrong tries (also across restarts): 5 recent ones show Forgot PIN
  let canForget = $state(false)
  async function checkPin(p: string) {
    const r = await go(target, p)
    if (r.ok) { pinNote = ''; canForget = false } else { canForget = r.left === 0; pinNote = lockText(r); pinCmp?.wrong() }
  }
  // Forgot PIN: Windows asks for the Windows sign-in; on every system it needs 5 recent wrong tries and no family rules
  async function forgot() {
    const p = app.profiles[target]
    try {
      const r = await api.pinForgot(p.id!)
      if (!r.ok) { toast(tr('Not confirmed. The PIN stays.')); return }
      p.pin = null; canForget = false; pinNote = ''
      toast(tr('PIN removed. You can set a new one in the profile menu.'), 5000)
      go(target)
    } catch (e) { toast(tr(String(e)), 6000) }
  }
  async function create() {
    const n = name.trim() || (guest ? 'Guest' : 'Player')
    const i = await addProfile(n, guest)
    if (i < 0) return
    await setG('avatar:' + app.profiles[i].id, pic)
    if (kidNew && !guest) {
      const id = app.profiles[i].id!
      const pin = await askParent('Parent PIN', id)
      if (pin === null) { if ((await api.deleteProfile(id).catch(() => null))?.ok) app.profiles.splice(i, 1); return }
      if (kidParents.length) await api.familySet(id, 'parents', kidParents.join(','), pin || undefined)
      await api.familySet(id, 'child', 'true', pin || undefined)
      await loadAccounts()
    }
    kidNew = false
    name = ''; mode = 'pick'; pic = randomPic()
    // a new player starts with the layout saved as the default for new players
    if (app.profiles[i].id != null) await api.padDefaultApply(app.profiles[i].id!).catch(() => {})
    await go(i)
  }
  async function keep(i: number) { const id = app.profiles[i].id!; await api.keepGuest(id); app.profiles[i].kind = { kind: 'guest', temporary: false }; toast('Guest kept'); mode = 'pick' }
  // what removing the chosen profile needs and takes with it (asked from Rust, which also enforces it)
  let ask = $state<Awaited<ReturnType<typeof api.deleteAsk>> | null>(null)
  let delNote = $state('')
  let delCmp: ReturnType<typeof Pin> | undefined = $state()
  const WHY: Record<string, string> = {
    missing: 'This profile no longer exists.',
    last: 'The only profile cannot be removed. Add another one first.',
    adult: 'The last adult profile cannot be removed. Add another adult first.',
    child: 'Only an adult can remove a profile. Switch to an adult profile.',
  }
  const why = (w: string) => tr(WHY[w] ?? w)
  async function loadAsk(i: number) { ask = null; try { ask = await api.deleteAsk(app.profiles[i].id!) } catch (e) { toast(why(String(e)), 6000) } }
  function options(i: number) { target = i; mode = 'menu'; loadAsk(i) }
  let alsoSaves = $state(false)
  async function askRemove(i: number) { target = i; delNote = ''; alsoSaves = false; await loadAsk(i); if (ask) mode = 'remove' }
  async function remove(i: number, pin?: string) {
    const id = app.profiles[i].id!
    const cur = pid()
    let r
    try { r = await api.deleteProfile(id, pin, alsoSaves) } catch (e) { toast(why(String(e)), 6000); mode = 'menu'; return }
    if (!r.ok) { delNote = pin ? lockText(r) : ''; if (mode === 'removepin') delCmp?.wrong(); mode = 'removepin'; return }
    app.profiles.splice(i, 1)
    loadAccountsLater()
    if (id === cur) {
      // never slide into another profile without its PIN: someone has to pick
      app.mustPick = true
      app.pinPending = true
      app.prof = Math.max(0, app.profiles.findIndex(p => !p.pin))
    } else app.prof = Math.max(0, app.profiles.findIndex(p => p.id === cur))
    target = -1; from = -1; mode = 'pick'
    toast(tr('Profile removed'))
  }
  let from = $state(-1) // the card a PIN pad or a profile's page was opened from: back leads there
  function back() { if (mode === 'setpin' && (forPin || afterPin === 'add')) return leavePin(false); if (picking !== null) { from = picking === 'new' ? -1 : picking; picking = null } else if (mode !== 'pick') { from = target; mode = 'pick' } else if (app.profiles.length && !app.mustPick && !app.pinPending) closeOv('who') }
  let afterPin = $state<'menu' | 'add'>('menu')
  // opened only to choose a PIN: done or cancelled leads straight back to where that was asked
  const forPin = app.setPinFor !== null
  function leavePin(done: boolean) { if (forPin) closeOv('who'); else mode = afterPin === 'add' ? 'add' : done ? 'pick' : 'menu'; afterPin = 'menu' }
  $effect(() => { const id = app.setPinFor; if (id === null) return; app.setPinFor = null; const i = app.profiles.findIndex(p => p.id === id); if (i < 0) return; afterPin = untrack(() => mode) === 'add' ? 'add' : 'menu'; target = i; mode = 'setpin'; loadAsk(i) })
  $effect(() => { const id = app.removeAsk; if (id === null) return; app.removeAsk = null; const i = app.profiles.findIndex(p => p.id === id); if (i >= 0) askRemove(i) })
  $effect(() => { backHandlers.who = back; return () => { delete backHandlers.who; sw.focus = -1 } })
  // a profile's options (Y, or O on the keyboard) open with their first button focused, like every other step
  // so does the PIN pad, and the list after going back (typing a name keeps its own focus)
  $effect(() => { if (mode === 'add') return; const t = setTimeout(() => focusFirst(), 60); return () => clearTimeout(t) })
</script>

<div class="who" data-ov>
  {#if mode === 'pick'}
    <div class="lg-title title">{t('who')}</div>
    <div class="row" class:many={app.profiles.length > 5} class:crowd={app.profiles.length > 14} onfocusin={(e) => (e.target as HTMLElement).closest('.cell, .prof')?.scrollIntoView({ block: 'nearest' })}>
      {#each app.profiles as p, i (p.id)}
        <div class="cell">
        <button class="prof lg-inset quiet" data-f data-default={i === (from >= 0 ? from : sw.focus >= 0 ? sw.focus : app.prof) ? '' : undefined} style:--pc={playerColor(p.id) || undefined} onclick={() => pick(i)} onoptions={() => options(i)} oncontextmenu={(e) => { e.preventDefault(); options(i) }}>
          <span class="av"><Avatar id={p.id} name={p.name} />{#if p.pin}<i class="lk"><Icon name="lock" size={18} /></i>{/if}</span>
          <span class="nm">{p.name}</span>
          {#if isGuest(i)}<span class="tag">{temp(i) ? 'Temporary guest' : 'Guest'}</span>{:else if roleOf(p.id) === 'child'}<span class="tag">{tr('Child')}</span>{/if}
        </button>
        <button class="more lg-pill" data-f aria-label={tf('Options for {0}', raw(p.name))} title={tr('Options')} onclick={() => options(i)}><Icon name="dots" size={22} /></button>
        </div>
      {/each}
      <button class="prof lg-inset quiet" data-f onclick={() => { guest = false; mode = 'add' }}><span class="av add"><Icon name="plus" size={54} sw={1.3} /></span><span class="nm">{t('addProfile')}</span></button>
      <button class="prof lg-inset quiet" data-f onclick={() => { guest = true; mode = 'add' }}><span class="av add"><Icon name="user" size={54} sw={1.3} /></span><span class="nm">{t('addGuest')}</span></button>
    </div>
    <div class="hint muted"><HintText text='The three dots, a right click or [y] on a profile: PIN, picture, colour or remove. Hold [lb] and [rb] anywhere to switch player.' /></div>
  {:else if mode === 'add'}
    <div class="lg-title title">{guest ? t('addGuest') : t('addProfile')}</div>
    <div class="field lg-field"><span class="avm"><Avatar name={name} {pic} /></span><TextCaret value={name} placeholder={guest ? 'Guest name' : 'Name'} /></div>
    <div class="acts">
      <button class="lg-pill pri" data-f data-default onclick={create}><Icon name="check" size={24} />{guest ? 'Add guest' : 'Create profile'}</button>
      <button class="lg-pill" data-f onclick={() => (picking = 'new')}><Icon name="image" size={24} />Picture</button>
      {#if !guest}<button class="lg-pill" data-f aria-pressed={kidNew} onclick={toggleKid}><Icon name="user" size={24} />{kidNew ? tr('Child') : tr('Adult')}</button>{/if}
      <button class="lg-pill" data-f onclick={() => { name = ''; kidNew = false; mode = 'pick' }}>Cancel</button>
    </div>
    {#if kidNew && !guest && adults().filter(p => p.id !== null).length > 1}
      <ParentPick center chosen={kidParents} onpick={(ids) => (kidParents = ids)} />
    {/if}
    <Keys bind:value={name} onenter={create} max={16} />
    <div class="muted small">{guest ? 'Guests have no store logins and are removed when you are done, unless you keep them.' : kidNew ? 'Every parent you choose can decide for this child. You can change this later in Settings, Profiles.' : 'Profiles keep their own saves, look, favourites and play time. Every adult has their own PIN and private data.'}</div>
    {#if guest}<div class="muted small">{tr("A guest's save games are separate only in games where Own save game per player is on.")}</div>{/if}
  {:else if mode === 'pin'}
    <Pin bind:this={pinCmp} note={pinNote} title="Enter the PIN for {app.profiles[target].name}" onsubmit={checkPin} oncancel={() => { canForget = false; mode = 'pick' }} />
    {#if canForget}<button class="lg-pill forgot" data-f onclick={forgot}><Icon name="lock" size={22} />{tr('Forgot PIN?')}</button>{/if}
  {:else if mode === 'locked'}
    {#if unlocking === null}
      <div class="lg-title title">{app.profiles[target].name}</div>
      <div class="muted small">{tr('The PIN could not be restored. An adult with a PIN has to set a new one.')}</div>
      <div class="acts">
        <button class="lg-pill" data-f onclick={() => (mode = 'pick')}>{tr('Back')}</button>
        <button class="lg-pill" data-f data-default onclick={unlock}><Icon name="lock" size={24} />{tr('Set a new PIN')}</button>
      </div>
    {:else}
      <Pin title="Choose a PIN for {app.profiles[target].name}" onsubmit={setNew} oncancel={() => (unlocking = null)} />
    {/if}
  {:else if mode === 'setpin'}
    <Pin title="Choose a PIN for {app.profiles[target].name}" onsubmit={async (code: string) => { const p = app.profiles[target]; const r = await api.pinSet(p.id!, code); if (!r.ok) { toast(lockText(r) || 'Wrong PIN'); return } p.pin = 'set'; toast('PIN set'); leavePin(true) }} oncancel={() => leavePin(false)} />
  {:else if mode === 'menu'}
    <div class="lg-title title">{app.profiles[target].name}</div>
    <div class="menu">
      {#if temp(target)}<button class="lg-pill" data-f data-default onclick={() => keep(target)}><Icon name="heart" size={24} />{t('keep')}</button>{/if}
      <button class="lg-pill" data-f data-default={temp(target) ? undefined : ''} onclick={async () => { const p = app.profiles[target]; if (p.pin === 'locked') { unlocking = null; mode = 'locked'; return } if (!p.pin) { mode = 'setpin'; return } const cur = await askOwn(p.id!, 'Enter the current PIN'); if (cur === null) return; const r = await api.pinSet(p.id!, '', cur); if (!r.ok) { toast(lockText(r) || 'Wrong PIN'); return } p.pin = null; toast('PIN removed'); mode = 'pick' }}><Icon name="lock" size={24} />{app.profiles[target].pin ? 'Remove PIN' : 'Protect with PIN'}</button>
      <button class="lg-pill" data-f onclick={() => (picking = target)}><Icon name="image" size={24} />Change picture</button>
      {#if app.profiles[target].id === pid() && !app.pinPending && !app.mustPick}<button class="lg-pill" data-f onclick={() => openOv('playerlook')}><Icon name="palette" size={24} />{tr('Colour and look')}</button>
      <button class="lg-pill" data-f onclick={() => openOv('playergames')}><Icon name="user" size={24} />{tr('Games and accounts')}</button>{/if}
      <button class="lg-pill danger" data-f disabled={!!ask?.refused} onclick={() => askRemove(target)}><Icon name="x" size={24} />{t('remove')}</button>
    </div>
    {#if ask?.refused}<div class="muted small">{why(ask.refused)}</div>{/if}
  {:else if mode === 'remove' && ask}
    <div class="lg-title title">{tf('Remove {0}?', raw(app.profiles[target].name))}</div>
    {#if ask.refused}
      <div class="muted small">{why(ask.refused)}</div>
      <div class="acts"><button class="lg-pill" data-f data-default onclick={back}>{tr('Back')}</button></div>
    {:else}
      <div class="muted small">{tf('Deleted for good: {0} hours of play in {1} games, this profile\u2019s settings, PIN, picture and store sign-ins.', Math.round(ask.secs / 3600), ask.games)}{#if ask.linked} {tr('Its online account is unlinked from this PC.')}{/if}</div>
      {#if isGuest(target)}
        <div class="muted small">{tr('The save copies Obsydyn made for this guest are deleted too. The games\u2019 own folders stay.')}</div>
      {:else if ask.saves.length}
        <div class="muted small">{tf('Saves of: {0}', raw(ask.saves.slice(0, 6).join(', ') + (ask.saves.length > 6 ? ', \u2026' : '')))}</div>
        <button class="lg-pill" data-f aria-pressed={alsoSaves} onclick={() => (alsoSaves = !alsoSaves)}>{tr(alsoSaves ? 'Game saves: delete them too' : 'Game saves: keep them')}</button>
      {/if}
      <div class="acts">
        <button class="lg-pill" data-f data-default onclick={back}>{tr('Cancel')}</button>
        <button class="lg-pill danger" data-f onclick={() => remove(target)}><Icon name="x" size={24} />{tr('Remove profile')}</button>
      </div>
    {/if}
  {:else if mode === 'removepin' && ask}
    <Pin bind:this={delCmp} note={delNote} title={tf('PIN of {0} to remove {1}', raw(ask.names.join(', ')), raw(app.profiles[target].name))} onsubmit={(code: string) => remove(target, code)} oncancel={() => (mode = 'pick')} />
  {/if}
</div>

{#if picking !== null}
  <AvatarPicker value={picking === 'new' ? pic : gs('avatar:' + app.profiles[picking].id, '')} oncancel={() => (picking = null)} onpick={async v => { if (picking === 'new') pic = v; else if (picking !== null) { await setG('avatar:' + app.profiles[picking].id, v); mode = 'pick' } picking = null }} />
{/if}

<style>
  .who { position: absolute; inset: 0; z-index: 70; background: var(--lg-sheet-bg); backdrop-filter: var(--lg-sheet-blur); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 44px; padding: 48px 0; box-sizing: border-box; animation: in 0.4s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .title { font-size: 3rem; text-align: center; }
  .danger { color: #ff9a9a; }
  .cell { display: flex; flex-direction: column; align-items: center; gap: 8px; }
  .more { width: 52px; height: 44px; padding: 0; display: grid; place-items: center; opacity: 0.65; }
  .more:hover, .more:focus { opacity: 1; }
  button:disabled { opacity: 0.45; }
  .row { display: flex; gap: 52px; flex-wrap: wrap; justify-content: center; max-width: 1500px; }
  /* many players: smaller cards, more in a row; what still does not fit scrolls between the title and the hint */
  .title, .hint { flex: none; }
  .row.many { gap: 26px 30px; max-width: 1640px; min-height: 0; overflow-y: auto; scrollbar-width: none; padding: 18px 24px; }
  .many .prof { width: 168px; gap: 10px; padding: 12px; border-radius: 30px; }
  .many .av { width: 132px; height: 132px; font-size: 3.1rem; }
  .many .nm { font-size: 1.25rem; }
  .many .cell { gap: 6px; }
  .many .more { height: 38px; }
  .row.crowd { gap: 18px 22px; }
  .crowd .prof { width: 144px; padding: 10px; border-radius: 26px; }
  .crowd .av { width: 108px; height: 108px; font-size: 2.5rem; }
  .crowd .nm { font-size: 1.125rem; }
  .prof { box-sizing: border-box; display: flex; flex-direction: column; align-items: center; gap: 16px; width: 200px; padding: 14px; border-radius: 34px; }
  .av { position: relative; overflow: visible; width: 168px; height: 168px; border-radius: 50%; display: grid; place-items: center; font-size: 4rem; font-weight: 750; color: #0a0c14; text-shadow: 0 2px 0 rgba(255, 255, 255, 0.4); transition: box-shadow 0.3s; }
  .av { box-shadow: 0 0 0 3px color-mix(in srgb, var(--pc, transparent) 70%, transparent); }
  .prof:focus .av { box-shadow: 0 0 0 4px var(--pc, rgba(10, 12, 20, 0.2)), 0 14px 34px color-mix(in srgb, var(--pc, #000) 38%, rgba(0, 0, 0, 0.4)); }
  /* the focused card is white: the dashed circle and its sign turn dark with it */
  .prof:focus .av.add { background: rgba(10, 12, 20, 0.06); border-color: rgba(10, 12, 20, 0.45); color: #0a0c14; }
  .av.add { background: rgba(255, 255, 255, 0.07); border: 2px dashed rgba(255, 255, 255, 0.28); color: var(--ink); text-shadow: none; }
  .lk { position: absolute; right: 2px; bottom: 6px; width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; background: #0a0c14; color: #fff; }
  .nm { font-size: 1.5rem; font-weight: 650; text-align: center; max-width: 100%; overflow-wrap: anywhere; line-height: 1.2; text-wrap: balance; }
  .tag { font-size: 0.9375rem; font-weight: 650; padding: 4px 12px; border-radius: 12px; background: rgba(255, 255, 255, 0.12); color: var(--lg-sub); margin-top: -6px; }
  .hint { font-size: 1.125rem; max-width: 760px; text-align: center; line-height: 1.4; }
  .field { min-width: min(560px, 1728px); height: 84px; border-radius: 42px; padding: 0 36px; font-size: 2rem; font-weight: 600; word-break: normal; }
  .avm { position: relative; width: 52px; height: 52px; border-radius: 50%; display: grid; place-items: center; font-size: 1.5rem; font-weight: 750; color: #0a0c14; margin: 0 18px 0 -16px; flex: none; }
  .menu, .acts { display: flex; gap: 16px; flex-wrap: wrap; justify-content: center; max-width: 1200px; }
  .small { font-size: 1.0625rem; max-width: 700px; text-align: center; }
  .forgot { align-self: center; margin-top: 18px; display: inline-flex; align-items: center; gap: 10px; height: 52px; padding: 0 22px; font-weight: 620; }
</style>
