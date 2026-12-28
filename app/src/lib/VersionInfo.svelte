<script lang="ts">
  import Row from './Row.svelte'
  import { api } from './api'
  import { app, gs, toast, updChannel } from './state.svelte'
  import { tr, locale } from './lang.svelte'

  const built = typeof __APP_BUILD__ === 'string' ? __APP_BUILD__ : ''
  let os = $state('')
  let webview = $state('')
  api.versionInfo().then(([o, w]) => { os = o; webview = w }).catch(() => {})

  const channel = $derived(tr(({ stable: 'Stable', beta: 'Beta', nightly: 'Nightly' } as const)[updChannel() as 'stable' | 'beta' | 'nightly']))
  const last = $derived(Number(gs('upd_last', '0')))
  const checked = $derived(last ? new Date(last).toLocaleString(locale()) : tr('Never'))
  const news = $derived((() => { try { return (JSON.parse(gs('upd_notes', '[]')) as string[]).join(' · ') } catch { return '' } })())

  async function copy() {
    // nothing that says who: no names, folders or ids
    const text = [`app: ${app.version} (${updChannel()})`, `built: ${built}`, `system: ${os || app.platform}`, `webview: ${webview}`,
      `last update check: ${last ? new Date(last).toISOString() : 'never'}`].join('\n')
    try { await navigator.clipboard.writeText(text); toast(tr('Copied')) } catch { toast(tr('Could not copy')) }
  }
</script>

<Row label="Build date" value={built || tr('Not known')} />
<Row label="Update channel" value={channel} />
<Row label="Operating system" value={os || (app.platform === 'linux' ? 'Linux' : 'Windows')} />
<Row label="Web view" value={webview || tr('Not known')} />
<Row label="Last update check" value={checked} />
{#if news}<Row label="What is new" desc={news} />{/if}
<Row label="Version details" desc="For a bug report: no names and no folders" kind="button" value="Copy" onclick={copy} />
