<script lang="ts">
  // Settings for the screensaver and its picture frame, per profile.
  import Row from './Row.svelte'
  import { app, pv, setP, pbool, openOv } from './state.svelte'
  import { tf } from './lang.svelte'
  import { pairs } from './Opt'
  import { viewerIsAdult, frameMinutes, styleNow } from './rahmenstate.svelte'
  import { SAVER_MINUTES } from './savercalc'
  const times = $derived([...pairs([['0', 'Off']]), ...[...new Set([...SAVER_MINUTES.slice(1), frameMinutes()])].filter(n => n > 0).sort((a, b) => a - b).map(n => ({ v: String(n), l: tf('After {0} min', n) }))])
</script>

<Row label="Screensaver" desc="Starts when nothing is pressed. Any button ends it. Never over a game, a video or a call." kind="cycle" value={String(frameMinutes())} options={times} onchange={v => setP('saver_min', String(v))} />
<Row label="Screensaver style" kind="cycle" value={styleNow()} options={pairs([['crystal', 'Crystal'], ['aurora', 'Aurora'], ['landscapes', 'Landscapes'], ['space', 'Earth and space'], ['games', 'Your games'], ['pictures', 'Screenshots and game art'], ['mine', 'My pictures'], ['mix', 'A mix']])} onchange={v => setP('saver_style', String(v))} />
<Row label="Add your pictures" desc="From your phone with a QR code, or from this PC. They stay on this PC." kind="button" value="Open" onclick={() => openOv('ownpics')} />
<Row label="Clock on the screensaver" kind="toggle" on={pbool('frame_clock', true)} onchange={v => setP('frame_clock', String(v))} />
<Row label="Date on the screensaver" kind="toggle" on={pbool('saver_date', true)} onchange={v => setP('saver_date', String(v))} />
<Row label="Music name on the screensaver" kind="toggle" on={pbool('saver_song', false)} onchange={v => setP('saver_song', String(v))} />
<Row label="Picture title and credit" kind="toggle" on={pbool('saver_credit', true)} onchange={v => setP('saver_credit', String(v))} />
{#if (styleNow() === 'pictures') && app.profiles.length > 1 && viewerIsAdult()}
  <Row label="Also show screenshots without an owner" desc="Screenshots taken before Obsydyn noted who took them. Children and guests never see them." kind="toggle" on={pbool('frame_old', false)} onchange={v => setP('frame_old', String(v))} />
{/if}
<Row label="Try the screensaver" kind="button" value="Try it" onclick={() => openOv('rahmen')} />
