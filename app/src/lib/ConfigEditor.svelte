<script lang="ts">
  // One real settings file: its values as rows (on/off flips, numbers and text are typed), or the
  // whole text. Saving keeps a copy of the original the first time; Restore puts it back.
  import Icon from './Icon.svelte'
  import Row from './Row.svelte'
  import Entry from './Entry.svelte'
  import { api, type ConfigFile } from './api'
  import { parse, flip, isOn, type Parsed } from './cfgfile'
  import { app, toast } from './state.svelte'
  import { backHandlers, focusFirst } from './nav'
  let { file, onclose }: { file: ConfigFile; onclose: () => void } = $props()

  let text = $state('')
  let parsed = $state<Parsed | null>(null)
  let entries = $state<Parsed['entries']>([])
  let dirty = $state(false)
  let asText = $state(false)
  let filter = $state('')
  let editing = $state<number | null>(null)
  let backed = $state(false)

  async function load() {
    try {
      text = await api.readConfig(file.path)
      parsed = parse(file.name, text)
      entries = parsed?.entries ?? []
      asText = !parsed || !entries.length
      dirty = false
      setTimeout(() => focusFirst(), 60)
    } catch (e) { toast(String(e)); onclose() }
  }
  $effect(() => { backed = file.backed_up; load() })

  const shown = $derived(filter ? entries.filter(e => (e.key + ' ' + e.section).toLowerCase().includes(filter.toLowerCase())) : entries)
  function set(id: number, v: string) {
    if (!parsed) return
    parsed.set(id, v)
    entries = parsed.entries.map(e => ({ ...e }))
    text = parsed.text()
    dirty = true
  }
  async function save() {
    try { await api.writeConfig(file.path, text); dirty = false; backed = true; toast('Saved. The original is kept next to the file.') } catch (e) { toast(String(e)) }
  }
  async function restore() {
    try { await api.restoreConfig(file.path); backed = false; await load(); toast('The original is back') } catch (e) { toast(String(e)) }
  }
  function onText(e: Event) {
    text = (e.target as HTMLTextAreaElement).value
    dirty = true
    parsed = parse(file.name, text)
    entries = parsed?.entries ?? []
  }
  $effect(() => {
    backHandlers._page = () => (editing !== null ? (editing = null) : onclose())
    return () => { delete backHandlers._page }
  })
</script>

<div class="ce" data-ov>
  <div class="panel glass">
    <div class="top">
      <div><div class="eyebrow">{file.place}</div><div class="h2">{file.name}</div><div class="path">{file.path}</div></div>
      <div class="acts">
        <button class="btn primary" data-f disabled={!dirty} onclick={save}><Icon name="check" size={22} />Save</button>
        {#if parsed && entries.length}<button class="btn" data-f onclick={() => (asText = !asText)}><Icon name="sliders" size={22} />{asText ? 'Settings' : 'Text'}</button>{/if}
        {#if backed}<button class="btn" data-f onclick={restore}><Icon name="refresh" size={22} />Restore original</button>{/if}
        <button class="btn" data-f onclick={onclose}>{dirty ? 'Close without saving' : 'Close'}</button>
      </div>
    </div>
    {#if asText}
      <textarea class="txt" spellcheck="false" data-f value={text} oninput={onText}></textarea>
      {#if app.input === 'pad'}<div class="lead">{parsed && entries.length ? 'Editing the text itself needs a keyboard. With a controller, use the list of settings.' : 'This file can only be edited with a keyboard. Close leaves it as it is.'}</div>{/if}
    {:else}
      <div class="lead">{entries.length} settings. Changes are written to the file when you save; start the game again to see them.</div>
      {#if entries.length > 12}<input class="find" data-f placeholder="Find a setting" bind:value={filter} />{/if}
      <div class="rows scroll">
        {#each shown.slice(0, 200) as e (e.id)}
          {#if e.kind === 'bool'}
            <Row label={e.key} desc={e.section} kind="toggle" on={isOn(e.value)} onchange={() => set(e.id, flip(e.value))} />
          {:else}
            <Row label={e.key} desc={e.section} kind="button" value={e.value || 'Empty'} onclick={() => (editing = e.id)} />
          {/if}
        {/each}
      </div>
    {/if}
  </div>
</div>

{#if editing !== null}
  {@const e = entries[editing]}
  <Entry title={e.key} hint={e.section} value={e.value} onsave={v => { set(e.id, v); editing = null }} />
{/if}

<style>
  .ce { position: absolute; inset: 0; z-index: 66; background: var(--lg-dim-bg); backdrop-filter: var(--lg-sheet-blur); display: grid; place-items: center; }
  .panel { width: 1500px; height: 940px; border-radius: 44px; padding: 36px 42px; display: flex; flex-direction: column; gap: 16px; }
  .top { display: flex; justify-content: space-between; gap: 30px; align-items: flex-start; }
  .path { font-size: 0.9375rem; color: var(--faint); margin-top: 4px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; direction: rtl; text-align: left; }
  .acts { display: flex; gap: 12px; flex: none; }
  .acts :global(.btn:disabled) { opacity: 0.4; box-shadow: none; }
  .top > div:first-child { min-width: 0; }
  .rows { flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; padding: 6px; margin: -6px; }
  .txt { flex: 1; resize: none; border-radius: 26px; border: 1px solid var(--line); background: rgba(0, 0, 0, 0.35); color: var(--ink); font: 1.0625rem/1.5 ui-monospace, 'Cascadia Mono', Consolas, monospace; padding: 22px 26px; outline: none; }
  .txt:focus { box-shadow: 0 0 0 3px var(--ac); }
  .find { height: 60px; border-radius: 30px; border: 1px solid var(--line); background: rgba(255, 255, 255, 0.07); color: var(--ink); font-size: 1.1875rem; padding: 0 26px; outline: none; }
  .find:focus { box-shadow: 0 0 0 3px var(--ac); }
  /* rows keep their height: a clipped row may otherwise be squeezed when the list is long */
  .rows > :global(*) { flex-shrink: 0; }
</style>
