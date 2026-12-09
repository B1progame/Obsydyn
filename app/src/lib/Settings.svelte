<script lang="ts">
  import Icon from './Icon.svelte'
  import Row from './Row.svelte'
  import { app, closeOv, openOv, gs, gbool, setG, pv, pbool, setP, toast, profile, srcLabel } from './state.svelte'
  import { CATS } from './settings-data'
  import { THEMES, THEME_IDS, WALLS, FX_MODES, ACCENTS } from './theme'
  import { api } from './api'
  import { backHandlers, tabHandlers, focusFirst } from './nav'
  import { pairs, opts } from './Opt'
  import { t } from './i18n'
  import { MUSIC_PACKS } from './music'

  const cat = $derived(app.settingsCat)
  const num = (k: string, d: number) => parseFloat(pv(k, String(d)))
  const P = (k: string) => (v: any) => setP(k, String(v))
  const G = (k: string) => (v: any) => setG(k, String(v))
  const cap = (s: string) => s[0].toUpperCase() + s.slice(1)

  const pad = $state({ name: 'Wireless Controller', test: '' })
  const mapKeys = ['A', 'B', 'X', 'Y']
  let remap = $state<Record<string, string>>({})
  const full = $derived(profile()?.kind.kind === 'full')

  function pickCat(id: string) { app.settingsCat = id }
  function back() {
    const a = document.activeElement as HTMLElement | null
    if (a?.closest('[data-col="pane"]')) { (document.querySelector('.cat.on') as HTMLElement | null)?.focus(); return }
    closeOv('settings')
  }
  $effect(() => { backHandlers.settings = back; tabHandlers.settings = (d) => { const i = CATS.findIndex(c => c.id === app.settingsCat); app.settingsCat = CATS[(i + d + CATS.length) % CATS.length].id }; return () => { delete backHandlers.settings; delete tabHandlers.settings } })
  async function autostart(v: unknown) { await setG('autostart', String(v)); await api.setAutostart(!!v); toast(v ? 'Obsydyn starts with the system' : 'Autostart off') }
  async function homekey(v: unknown) { await setG('homekey', String(v)); await api.setHomeKey(!!v); toast(v ? 'The Windows key now opens Obsydyn' : 'Windows key is back to normal') }
  async function fullscreen(v: unknown) { await setG('fullscreen', String(v)); await api.setFullscreen(!!v) }
  async function lang(v: string) { await setG('lang', v); app.lang = v as 'en' | 'de' }
  async function setPin() {
    const p = profile(); if (!p) return
    p.pin = p.pin ? null : '1234'; await api.settingsSet(p.id, 'pin', p.pin ?? '')
    toast(p.pin ? 'PIN set to 1234. Change it with the PIN pad in a later step.' : 'PIN removed')
  }
  function checkUpdate() { app.upd = 'checking'; setTimeout(() => { app.upd = 'current'; toast('Obsydyn is up to date') }, 1400) }
  function applyRes(v: string) {
    const old = gs('res', '1920x1080@60'); setG('res', v)
    toast(`Resolution ${v}. Reverting in 15 s if you do not keep it.`, 15000)
    setTimeout(() => { if (gs('res') === v && !gs('res_keep')) setG('res', old) }, 15000)
  }
  let first = true
  $effect(() => { cat; if (first) { first = false; return } })
</script>

<div class="st" data-ov>
  <div class="blob b1"></div><div class="blob b2"></div>
  <div class="shell">
    <nav class="cats" data-col="cats">
      <div class="big">{t('settings')}</div>
      {#each CATS as c, i}
        <button class="cat" style:--h={i * 41 + 205} class:on={cat === c.id} data-f data-default={cat === c.id ? '' : undefined} onclick={() => pickCat(c.id)}><span class="ci"><Icon name={c.icon} size={26} /></span>{t(c.key)}</button>
      {/each}
      <button class="cat close" data-f onclick={back}><span class="ci plainci"><Icon name="left" size={26} /></span>{t('close')}</button>
    </nav>
    <div class="pane scroll" data-pane data-col="pane">
      <div class="ph">{t(CATS.find(c => c.id === cat)?.key ?? '')}</div>

      {#if cat === 'look'}
        <div class="sub">Theme</div>
        <div class="themes">
          {#each THEME_IDS as id}
            <button class="th" class:on={pv('theme', 'obsidian') === id} data-f onclick={() => setP('theme', id)} style="--a:{THEMES[id].pal[1]};--b:{THEMES[id].pal[2]};--c:{THEMES[id].pal[3]}"><i></i>{THEMES[id].name}</button>
          {/each}
        </div>
        <Row label="Follow the seasons" desc="Winter, spring, summer and autumn by date" kind="toggle" on={pbool('auto_season')} onchange={P('auto_season')} />
        <Row label="Wallpaper" kind="cycle" value={pv('wall', 'theme')} options={WALLS.map(w => ({ v: w, l: cap(w) }))} onchange={P('wall')} />
        <Row label="Effects" desc="Snow, petals, fireflies and more. They react to the mouse." kind="cycle" value={pv('fx', 'theme')} options={FX_MODES.map(w => ({ v: w, l: cap(w) }))} onchange={P('fx')} />
        <Row label="Snow settles on bars" desc="With snow, flakes land on the top edge of bars, tiles and cards and stay for a minute." kind="toggle" on={pv('snow_settle', 'true') === 'true'} onchange={P('snow_settle')} />
        <div class="sub">Accent colour</div>
        <div class="swatches">{#each ACCENTS as a}<button class="swc" class:on={pv('accent', 'theme') === a.id} data-f style:background={a.c || 'conic-gradient(#7aa2ff,#b69cff,#ff8fb1,#ffb454,#5eead4,#7aa2ff)'} aria-label={a.id} onclick={() => setP('accent', a.id)}></button>{/each}</div>
        <Row label="Glass style" kind="cycle" value={pv('glass', 'clear')} options={pairs([['clear', 'Clear'], ['frosted', 'Frosted'], ['tinted', 'Tinted']])} onchange={P('glass')} />
        <Row label="Top row length" desc="Games shown in your top row on Home" kind="cycle" value={pv('top_row', '9')} options={opts('5', '7', '9', '12', '15')} onchange={P('top_row')} />
        <div class="sub">Accessibility</div>
        <Row label="Text size" kind="cycle" value={pv('text_scale', '1')} options={pairs([['0.9', 'Small'], ['1', 'Normal'], ['1.2', 'Large'], ['1.4', 'Extra large']])} onchange={P('text_scale')} />
        <Row label="High contrast" kind="toggle" on={pv('contrast', 'normal') === 'high'} onchange={(v) => setP('contrast', v ? 'high' : 'normal')} />
        <Row label="Reduce motion" desc="Calmer transitions and no moving background" kind="toggle" on={pbool('reduce_motion')} onchange={P('reduce_motion')} />
        <Row label="Read aloud" desc="Speaks what is selected. A lighter built-in voice is used until VoiceStudio is connected." kind="toggle" on={pbool('read_aloud')} onchange={P('read_aloud')} />

      {:else if cat === 'sound'}
        <Row label="Main volume" kind="slider" pct={num('vol_main', 0.8)} onchange={P('vol_main')} />
        <Row label="Interface sounds" desc="Moving, selecting and opening. Never random pitch." kind="slider" pct={num('vol_ui', 0.6)} onchange={P('vol_ui')} />
        <Row label="Notification sounds" kind="slider" pct={num('vol_note', 0.5)} onchange={P('vol_note')} />
        <Row label="Background music" desc="Calm music made live. It pauses while a game is running." kind="cycle" value={pv('music_pack', 'aurora')} options={pairs(MUSIC_PACKS.map(p => [p[0], p[1]]))} onchange={P('music_pack')} />
        <Row label="Music volume" kind="slider" pct={num('vol_music', 0.35)} onchange={P('vol_music')} />
        <Row label="Sound pack" desc="Interface sound style." kind="cycle" value={pv('sound_pack', 'soft')} options={pairs([['soft', 'Soft'], ['crisp', 'Crisp'], ['off', 'Off']])} onchange={P('sound_pack')} />

      {:else if cat === 'controllers'}
        <Row label={pad.name} desc="Connected over Bluetooth · 82% battery" value="Player 1" />
        <Row label="Test buttons" desc="See every button, stick and trigger live, and try the rumble" kind="button" value="Open test" onclick={() => openOv('padtest')} />
        <Row label="Vibration" kind="toggle" on={pbool('haptics', true)} onchange={P('haptics')} />
        <Row label="Low battery warning" desc="Toast first, then pause with a reconnect card if it disconnects" kind="toggle" on={pbool('low_batt', true)} onchange={P('low_batt')} />
        <div class="sub">Remap</div>
        {#each mapKeys as k}
          <Row label="Button {k}" kind="cycle" value={remap[k] ?? k} options={opts(...mapKeys)} onchange={(v) => (remap[k] = String(v))} />
        {/each}
        <Row label="Join with a controller" desc="Press a button on a second controller to add a player, like on a console." kind="toggle" on={gbool('pad_join', true)} onchange={G('pad_join')} />

      {:else if cat === 'profiles'}
        <Row label={profile()?.name ?? ''} desc={full ? 'Full profile' : 'Guest'} value="Active" />
        <Row label="PIN" desc="Asks for a PIN when this profile is chosen" kind="toggle" on={!!profile()?.pin} onchange={setPin} />
        <Row label="Daily time limit" desc="Per profile. Parent PIN can add time." kind="cycle" value={pv('limit', 'off')} options={pairs([['off', 'Off'], ['60', '1 hour'], ['120', '2 hours'], ['180', '3 hours']])} onchange={P('limit')} />
        <Row label="When the limit is reached" kind="cycle" value={pv('limit_mode', 'quit')} options={pairs([['warn', 'Warn only'], ['quit', 'Warn, then quit'], ['hard', 'Hard stop']])} onchange={P('limit_mode')} />
        <Row label="Hide games by age" desc="Family controls decide which games show up" kind="cycle" value={pv('age', 'all')} options={pairs([['all', 'Show all'], ['12', 'Up to 12'], ['16', 'Up to 16']])} onchange={P('age')} />
        <div class="sub">Sharing</div>
        <Row label="Sharing default" desc="Whether others can start the games you own" kind="cycle" value={gs('share_default', 'always_allow')} options={pairs([['always_allow', 'Always allow'], ['ask_owner', 'Ask owner (PIN)'], ['block', 'Block']])} onchange={G('share_default')} />
        <Row label="Switching profile during a game" desc="Blocked by default, because the running game belongs to the current player." kind="toggle" on={gbool('allow_switch')} onchange={G('allow_switch')} />
        <Row label="Guests" desc="Guests are temporary and removed when you are done, unless you keep them." kind="button" value="Manage" onclick={() => { closeOv('settings'); openOv('who') }} />
        <Row label="Add a profile" kind="button" value="Open" onclick={() => { closeOv('settings'); openOv('who') }} />

      {:else if cat === 'accounts'}
        <Row label="Steam" desc="One shared default account for the whole family. Protected games always go through Steam." value={gs('steam_acc', 'Shared account')} />
        <Row label="Personal Steam accounts" desc="Optional, per profile" kind="toggle" on={gbool('steam_personal')} onchange={G('steam_personal')} />
        <Row label="Epic Games" desc="One login folder per profile, through Legendary" value={pv('epic_acc', 'Not signed in')} kind="button" onclick={() => toast('Epic sign-in opens a card here once Legendary is installed.')} />
        <Row label="GOG" desc="Sign in to read your library and achievements" value="Not signed in" kind="button" onclick={() => toast('GOG sign-in arrives with the GOG adapter.')} />
        <Row label="RetroAchievements" desc="Achievements for emulated games" value={pv('ra_user', 'Not set')} kind="button" onclick={() => toast('Enter your RetroAchievements user in a later version.')} />

      {:else if cat === 'library'}
        <Row label="Find games now" kind="button" value="Scan" onclick={() => { closeOv('settings'); openOv('scan') }} />
        <Row label="Scan folders" desc={gs('scan_roots', '').split('\n').filter(Boolean).join(', ') || 'None added yet'} kind="button" value="Add" onclick={() => { closeOv('settings'); openOv('scan') }} />
        <Row label="Scan on every start" kind="toggle" on={gbool('scan_start', true)} onchange={G('scan_start')} />
        <Row label="Watch for new PC ports" desc="Obsydyn finds ports installed with RecompLauncher and starts their programs directly." kind="toggle" on={gbool('watch_ports', true)} onchange={G('watch_ports')} />
        <Row label="Scheduled backups" desc="Saves, settings and profiles to a folder you choose" kind="cycle" value={gs('backup', 'off')} options={pairs([['off', 'Off'], ['weekly', 'Weekly'], ['daily', 'Daily']])} onchange={G('backup')} />

      {:else if cat === 'pc'}
        <div class="note">{app.native ? 'Managed by your system.' : 'Preview. In the Obsydyn app these control the real hardware.'}</div>
        <Row label="Wi-Fi" kind="toggle" on={pbool('wifi', true)} onchange={P('wifi')} />
        <Row label="Network" value="Connected" />
        <Row label="Bluetooth" kind="toggle" on={pbool('bt', true)} onchange={P('bt')} />
        <Row label="Offline mode" desc="Shows a badge and hides online features" kind="toggle" on={app.offline} onchange={(v) => (app.offline = !!v)} />

      {:else if cat === 'display'}
        <Row label="Resolution" desc="Switches back by itself after 15 seconds if you do not keep it" kind="cycle" value={gs('res', '1920x1080@60')} options={opts('1280x720@60', '1920x1080@60', '2560x1440@60', '3840x2160@60')} onchange={(v) => applyRes(String(v))} />
        <Row label="Refresh rate" kind="cycle" value={gs('hz', '60')} options={opts('60', '120', '144')} onchange={G('hz')} />
        <Row label="HDR" desc="Only if your screen supports it" kind="toggle" on={gbool('hdr')} onchange={G('hdr')} />
        <Row label="Upscaling" desc="FSR, DLSS or Lossless Scaling. Only what your machine supports is offered." kind="cycle" value={gs('upscale', 'off')} options={pairs([['off', 'Off'], ['fsr', 'FSR']])} onchange={G('upscale')} />
        <Row label="FPS counter" kind="toggle" on={pbool('fps')} onchange={P('fps')} />

      {:else if cat === 'startup'}
        <Row label="Start with the system" desc="Obsydyn opens when you sign in to the Family user" kind="toggle" on={gbool('autostart')} onchange={autostart} />
        <Row label="Windows key opens Obsydyn" desc="Windows only. Turns the Windows key into Home: back to this screen, or the control center during a game. Other Windows shortcuts like Win+D stop working while this is on. On Linux the controller Guide button is Home." kind="toggle" on={gbool('homekey')} onchange={homekey} />
        <Row label="Fullscreen" kind="toggle" on={gbool('fullscreen', true)} onchange={fullscreen} />
        <Row label="Startup animation" kind="cycle" value={gs('startup_anim', 'calm')} options={pairs([['calm', 'Calm, about 4 seconds'], ['fast', 'Fast, about 2 seconds'], ['off', 'Off']])} onchange={G('startup_anim')} />
        <Row label="Log in automatically" desc="Opens straight into the last profile. Profiles with a PIN still ask for it." kind="toggle" on={gbool('auto_login', true)} onchange={G('auto_login')} />
        <Row label="When waking from sleep" kind="cycle" value={gs('wake', 'resume')} options={pairs([['resume', 'Resume'], ['home', 'Go to Home']])} onchange={G('wake')} />
        <Row label="Language" kind="cycle" value={app.lang} options={pairs([['en', 'English'], ['de', 'Deutsch']])} onchange={(v) => lang(String(v))} />
        <Row label="Family account and sign-in" desc="Which account this PC opens into, and whether it signs in by itself" kind="button" value="Set up" onclick={() => { closeOv('settings'); app.guideAt = 'pc'; openOv('guide') }} />
        <Row label="Family members" desc="Manager PIN, children and their daily time" kind="button" value="Open" onclick={() => { closeOv('settings'); app.guideAt = 'family'; openOv('guide') }} />
        <Row label="Run the guide again" kind="button" value="Start" onclick={() => { closeOv('settings'); openOv('guide') }} />

      {:else if cat === 'updates'}
        <Row label="Obsydyn" desc={app.upd === 'checking' ? 'Checking…' : 'Version 0.1.0 · stable channel'} kind="button" value="Check now" onclick={checkUpdate} />
        <Row label="Ask before updating" kind="toggle" on={gbool('upd_ask', true)} onchange={G('upd_ask')} />
        <Row label="Update at night" desc="Only when no game is running" kind="toggle" on={gbool('upd_night')} onchange={G('upd_night')} />
        <Row label="System, ports and mods" desc="Bazzite, PC ports and Minecraft mods are listed here too once connected" value="Nothing to update" />

      {:else if cat === 'about'}
        <Row label="Obsydyn" value="0.1.0" />
        <Row label="System" value={app.platform === 'linux' ? 'Linux' : 'Windows'} />
        <Row label="Backend" value={app.native ? 'Obsydyn app' : 'Browser preview'} />
        <Row label="Games" value={String(app.games.length)} />
        <Row label="Profiles" value={String(app.profiles.length)} />
      {/if}
    </div>
  </div>
</div>

<style>
  .st { position: absolute; inset: 0; z-index: 62; background: radial-gradient(120% 90% at 20% 0%, #151a33 0%, #080a14 60%, #04050a 100%); animation: in 0.45s var(--ease); overflow: hidden; }
  @keyframes in { from { opacity: 0; transform: scale(1.03); } }
  .blob { position: absolute; border-radius: 50%; filter: blur(110px); opacity: 0.5; pointer-events: none; animation: bl 24s ease-in-out infinite alternate; }
  .b1 { width: 760px; height: 760px; left: -180px; top: 300px; background: color-mix(in srgb, var(--ac) 60%, transparent); }
  .b2 { width: 640px; height: 640px; right: -120px; top: -160px; background: color-mix(in srgb, var(--ac2) 50%, transparent); animation-delay: -9s; }
  @keyframes bl { to { transform: translate(90px, -60px) scale(1.15); } }
  .shell { position: absolute; inset: 0; display: grid; grid-template-columns: 640px 1fr; }
  .cats { padding: 48px 40px 32px 96px; display: flex; flex-direction: column; gap: 4px; }
  .big { font-size: 4rem; font-weight: 800; letter-spacing: -0.04em; margin: 0 0 18px 4px; }
  .cat { display: flex; align-items: center; gap: 20px; height: 64px; padding: 0 22px 0 12px; border-radius: 40px; font-size: 1.375rem; font-weight: 600; text-align: left; color: var(--dim); }
  .ci { width: 44px; height: 44px; border-radius: 14px; display: grid; place-items: center; color: #fff; background: linear-gradient(145deg, hsl(var(--h) 78% 62%), hsl(calc(var(--h) + 30) 70% 42%)); box-shadow: 0 6px 18px hsl(var(--h) 80% 30% / 0.5); flex: none; }
  .ci.plainci { background: rgba(255, 255, 255, 0.12); box-shadow: none; }
  .cat.on { background: rgba(255, 255, 255, 0.12); color: var(--ink); box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.2); }
  .cat:focus { background: #fff; color: #0a0c14; transform: scale(1.04); box-shadow: 0 16px 40px rgba(0, 0, 0, 0.4); }
  .cat.close { margin-top: auto; }
  .pane { padding: 84px 110px 70px 20px; display: flex; flex-direction: column; gap: 0; max-width: 1180px; }
  .ph { font-size: 2.75rem; font-weight: 760; letter-spacing: -0.03em; margin: 0 0 26px 6px; }
  .pane :global(.srow) { background: rgba(255, 255, 255, 0.075); backdrop-filter: blur(30px) saturate(1.6); border: 0; border-radius: 0; box-shadow: none; min-height: 92px; margin-top: 2px; }
  .pane :global(.srow::before) { display: none; }
  .pane :global(.srow:not(.srow + .srow)) { border-radius: 30px 30px 0 0; margin-top: 0; }
  .pane :global(.srow:not(:has(+ .srow))) { border-radius: 0 0 30px 30px; }
  .pane :global(.srow:not(.srow + .srow):not(:has(+ .srow))) { border-radius: 30px; }
  .pane :global(.srow:focus) { background: rgba(255, 255, 255, 0.2); border-radius: 30px; transform: scale(1.02); box-shadow: 0 0 0 3px #fff, 0 24px 60px rgba(0, 0, 0, 0.45); z-index: 3; }
  .pane :global(.srow .l) { font-size: 1.4375rem; }
  .pane :global(.sw) { transform: scale(1.12); }
      .sub { font-size: 0.9375rem; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--dim); margin: 40px 6px 14px; }
  .note { font-size: 1.0625rem; color: var(--dim); padding: 0 6px 6px; }
  .themes { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; }
  .th { height: 112px; border-radius: 26px; display: flex; flex-direction: column; justify-content: flex-end; gap: 8px; padding: 14px 18px; font-size: 1.125rem; font-weight: 650; position: relative; overflow: hidden; background: linear-gradient(160deg, var(--a), #05060a); border: 1px solid var(--line); text-align: left; }
  .th i { position: absolute; right: -20px; top: -20px; width: 90px; height: 90px; border-radius: 50%; background: radial-gradient(var(--c), var(--b) 60%, transparent 70%); opacity: 0.8; }
  .th.on { box-shadow: inset 0 0 0 3px var(--ink); }
  .th:focus { transform: scale(1.05); }
  .swatches { display: flex; gap: 14px; padding: 6px; }
  .swc { width: 58px; height: 58px; border-radius: 50%; border: 3px solid transparent; }
  .swc.on { border-color: #fff; }
  .swc:focus { transform: scale(1.15); }
</style>
