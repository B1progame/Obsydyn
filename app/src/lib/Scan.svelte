<script lang="ts">
  import Icon from './Icon.svelte'
  import Keys from './Keys.svelte'
  import Row from './Row.svelte'
  import { app, closeOv, openOv, rescan, gs, setG, toast } from './state.svelte'
  import { backHandlers } from './nav'
  let busy = $state(false)
  let adding = $state(false)
  let path = $state('')
  const sources = [['Steam', ['steam'], 'Every Steam library, on every drive'], ['Epic, GOG and Amazon', ['epic', 'gog'], 'Through Heroic, the Epic Games Launcher or Legendary'], ['Xbox and Game Pass', ['xbox'], 'Windows only'], ['Minecraft', ['minecraft_java', 'minecraft_bedrock'], 'Java through Prism, Bedrock through its launcher'], ['Launcher apps', ['app'], 'Heroic, Modrinth, CurseForge, Lunar Client and more'], ['PC ports and recomps', ['recomp'], 'From RecompLauncher, and ports like Ship of Harkinian'], ['Emulators', ['emulator'], 'Folders of your own game files']] as [string, string[], string][]
  const count = (k: string[]) => app.games.filter(g => k.includes(g.source) && !g.id.startsWith('demo:')).length
  async function run() {
    busy = true
    const n = await rescan()
    busy = false
    toast(app.native ? (n ? `Found ${n} games` : 'No games found. Add the folder where your games are.') : 'Scanning needs the Obsydyn app. This browser view has no access to your disk.')
  }
  async function addFolder() { const l = gs('scan_roots', ''); await setG('scan_roots', (l ? l + '\n' : '') + path.trim()); path = ''; adding = false; toast('Folder added'); run() }
  $effect(() => { backHandlers.scan = () => (adding ? (adding = false) : closeOv('scan')); return () => { delete backHandlers.scan } })
</script>

<div class="sc" data-ov>
  <div class="panel glass">
    {#if !adding}
      <div class="h2">Find games</div>
      <div class="list">
        {#each sources as s}<Row label={s[0]} desc={s[2]} value="{count(s[1])} found" />{/each}
      </div>
      <div class="acts">
        <button class="btn primary" data-f data-default onclick={run}><Icon name="refresh" size={24} />{busy ? 'Looking…' : 'Scan now'}</button>
        <button class="btn" data-f onclick={() => (adding = true)}><Icon name="folder" size={24} />Add a folder</button>
        <button class="btn" data-f onclick={() => { closeOv('scan'); openOv('analyze') }}><Icon name="shield" size={24} />Check this PC</button>
        <button class="btn" data-f onclick={() => closeOv('scan')}>{'Close'}</button>
      </div>
    {:else}
      <div class="h2">Add a folder</div>
      <div class="field">{path || 'Type or paste the folder path'}<i class="caret"></i></div>
      <Keys bind:value={path} onenter={addFolder} max={80} />
    {/if}
  </div>
</div>

<style>
  .sc { position: absolute; inset: 0; z-index: 65; background: rgba(4, 5, 9, 0.7); backdrop-filter: blur(24px); display: grid; place-items: center; animation: in 0.35s var(--ease); }
  @keyframes in { from { opacity: 0; } }
  .panel { width: 1080px; border-radius: 44px; padding: 40px 44px; display: flex; flex-direction: column; gap: 22px; }
  .list { display: flex; flex-direction: column; gap: 10px; }
  .acts { display: flex; gap: 14px; margin-top: 8px; }
  .field { height: 76px; border-radius: 38px; background: rgba(255, 255, 255, 0.08); display: flex; align-items: center; padding: 0 30px; font-size: 1.5rem; }
  .caret { width: 3px; height: 34px; background: var(--ac); margin-left: 4px; animation: bl 1s steps(2) infinite; }
  @keyframes bl { 50% { opacity: 0; } }
</style>
