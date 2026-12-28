<script lang="ts">
  // The controller extras on the remap screen: for one game, its DualSense trigger and rumble profile and
  // the keyboard-and-mouse switch; for everyone, gyro aiming. All off until the person turns them on.
  import Row from './Row.svelte'
  import Icon from './Icon.svelte'
  import { app, pv, pbool, setP, toast } from './state.svelte'
  import { RISK } from './padfx.svelte'
  import { pairs } from './Opt'
  import { nameOf, type Ctl } from './remap'
  import { TRIGGERS, RUMBLES, GYRO_HOLD, GYRO_SENS, gyroSensKey, trigKey, rumbleKey, kbmKey, gameFx, btGameKey, BT_GAME } from './ctlfx'
  import { tr, tf } from './lang.svelte'
  let { scope = '', ps = false }: { scope?: string; ps?: boolean } = $props()

  const fx = $derived(gameFx(scope))
  const holdName = (h: string) => (h ? tf('Hold {0}', tr(nameOf(h as Ctl, ps))) : 'Always on')
  const mode = $derived(pv('gyro_mode', 'mouse') === 'stick' ? 'stick' : 'mouse')
  const gyroOn = $derived(pbool('gyro', false))
  const canStick = $derived(app.platform === 'windows' || app.platform === 'linux')
</script>

{#if scope}
  <div class="cap pad lg-cap">This game's controller</div>
  <Row label="Keyboard and mouse" desc="This game is played with keyboard and mouse: Obsydyn's controller shortcuts stay off and no virtual controller is made. The touchpad mouse still works." kind="toggle" on={fx.kbm} onchange={v => setP(kbmKey(scope), String(!!v))} />
  {#if app.platform !== 'linux'}<Row label="Controller over Bluetooth in this game" desc="Automatic uses the virtual controller when the game understands only Xbox controllers, or when Controller over Bluetooth is set to Everything. Choose Original controller if the game reads the controller itself." kind="cycle" value={pv(btGameKey(scope), '')} options={pairs(BT_GAME)} onchange={v => { setP(btGameKey(scope), String(v)); if (v === 'bridge') toast(tr(RISK), 9000, 'pad') }} />{/if}
  <Row label="Adaptive triggers (DualSense)" desc="Resistance in the triggers while this game runs. Off leaves them to the game." kind="cycle" value={fx.trig} options={pairs(TRIGGERS)} onchange={v => setP(trigKey(scope), String(v))} />
  <Row label="Rumble strength" desc={app.platform === 'linux' ? "Scales the game's rumble on its way to the controller. Needs the remap to reach games." : "Scales the game's rumble on its way to the controller. Needs the remap on Windows to reach games."} kind="cycle" value={pv(rumbleKey(scope))} options={pairs(RUMBLES)} onchange={v => setP(rumbleKey(scope), String(v))} />
  {#if gyroOn}<Row label="Aim speed in this game" desc="Gyro sensitivity for this game only. Follows your own setting when it is left alone." kind="cycle" value={pv(gyroSensKey(scope))} options={[{ v: '', l: tr('As set for everything') }, ...pairs(GYRO_SENS)]} onchange={v => setP(gyroSensKey(scope), String(v))} />{/if}
{/if}

<div class="cap pad lg-cap">Gyro aiming</div>
<Row label="Gyro aiming" desc="Turn a DualSense or DualShock 4 to move the pointer or the right stick. Switch Pro controllers are not supported." kind="toggle" on={gyroOn} onchange={v => setP('gyro', String(!!v))} />
{#if gyroOn}
  <Row label="Gyro acts as" desc={mode === 'stick' ? (app.platform === 'linux' ? 'Added to the right stick of the virtual controller, and works while a game starts from Obsydyn.' : canStick ? 'Added to the right stick of the virtual controller. Needs ViGEmBus, and works while a game starts from Obsydyn.' : 'Only on Windows with ViGEmBus.') : app.platform === 'linux' ? 'The mouse pointer, in web apps and everywhere outside Obsydyn. Without access to /dev/uinput only in web apps.' : 'The mouse pointer, in web apps and everywhere outside Obsydyn.'} kind="cycle" value={mode} options={pairs([['mouse', 'Mouse'], ['stick', 'Right stick']])} onchange={v => setP('gyro_mode', String(v))} />
  <Row label="Switch on with" desc="Hold a button to aim, so the pointer stays still the rest of the time." kind="cycle" value={pv('gyro_hold', '')} options={GYRO_HOLD.map(h => ({ v: h, l: tr(holdName(h)) }))} onchange={v => setP('gyro_hold', String(v))} />
  <Row label="Gyro sensitivity" kind="cycle" value={pv('gyro_sens', '1')} options={pairs(GYRO_SENS)} onchange={v => setP('gyro_sens', String(v))} />
  <Row label="Flip left and right" desc="If turning moves the wrong way" kind="toggle" on={pbool('gyro_invx', false)} onchange={v => setP('gyro_invx', String(!!v))} />
  <Row label="Flip up and down" kind="toggle" on={pbool('gyro_invy', false)} onchange={v => setP('gyro_invy', String(!!v))} />
{/if}
<div class="note"><Icon name="pad" size={20} /><span>Gyro is read from the controller over USB or Bluetooth. Steam or a game that holds the controller exclusively may keep it from Obsydyn.</span></div>

<style>
  .cap.pad { margin-top: 10px; padding-left: 6px; }
  .note { display: flex; gap: 10px; align-items: flex-start; color: var(--dim); font-size: 0.9375rem; line-height: 1.4; padding: 6px; }
</style>
