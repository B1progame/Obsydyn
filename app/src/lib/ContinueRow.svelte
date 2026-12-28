<script lang="ts">
  // "Continue playing" on Home: this player's own last games, with when they played, for how long and how
  // much time is left today. One click starts the game again.
  import Art from './Art.svelte'
  import Icon from './Icon.svelte'
  import { app, pid, byId, playGame, playTotal, since, pv } from './state.svelte'
  import { api, type ContinueRow } from './api'
  import { duration, t } from './i18n'
  import { tr, tf } from './lang.svelte'
  let { max = 4, onempty }: { max?: number; onempty?: (empty: boolean) => void } = $props()

  let data = $state<ContinueRow | null>(null)
  // loaded again when the player changes, when a play ended, or a game starts or stops
  $effect(() => {
    const id = pid(); void app.recent.join(); void app.running.length
    api.playerContinue(id, 12).then(r => { if (id === pid()) data = r }).catch(() => { if (id === pid()) data = null })
  })
  const hidden = $derived<string[]>((() => { try { return JSON.parse(pv('no_strip', '[]')) } catch { return [] } })())
  const items = $derived((data?.items ?? []).map(i => ({ ...i, g: byId(i.game) })).filter(i => i.g && i.g.installed && !hidden.includes(i.game)).slice(0, max))
  $effect(() => { onempty?.(items.length === 0) })
  const running = (id: string) => app.running.some(r => r.game === id)
</script>

{#if items.length}
  <div class="cr" role="group" aria-label={tr('Continue playing')}>
    <div class="head">
      <span class="cap">{tr('Continue playing')}</span>
      {#if data?.left_today != null}<span class="left"><Icon name="clock" size={18} />{data.left_today > 0 ? tf('{0} left today', duration(data.left_today)) : tr('No time left today')}</span>{/if}
    </div>
    <div class="cards">
      {#each items as it, n (it.game)}
        <button class="cc lg-inset quiet" class:first={n === 0} data-f data-entry={n === 0 ? '' : undefined} onclick={() => playGame(it.g!)}>
          <span class="cv"><Art g={it.g} /></span>
          <span class="tx">
            <b>{it.g!.title}</b>
            <span class="l1">{#if running(it.game)}<span>{t('resume')}</span>{:else if it.last_at}<span>{since(it.last_at)}</span><i class="dot"></i>{/if}<span>{it.last_secs < 60 ? tr('Under a minute') : duration(it.last_secs)}</span></span>
            <span class="l2">{tf('{0} in total', duration(Math.max(it.total_secs, playTotal(it.g!))))}</span>
          </span>
          <span class="go"><Icon name="play" size={22} /></span>
        </button>
      {/each}
    </div>
  </div>
{/if}

<style>
  .cr { display: flex; flex-direction: column; gap: 12px; margin-top: 6px; }
  .head { display: flex; align-items: center; gap: 18px; min-height: 28px; }
  .cap { font-size: 1rem; font-weight: 650; letter-spacing: 0.05em; text-transform: uppercase; color: rgba(244, 246, 251, 0.7); }
  .left { display: inline-flex; align-items: center; gap: 8px; font-size: 1rem; font-weight: 560; padding: 4px 14px 4px 10px; border-radius: 999px; background: rgba(255, 255, 255, 0.09); color: rgba(244, 246, 251, 0.86); }
  .cards { display: flex; gap: 14px; padding: 8px; margin: -8px; }
  .cc { display: flex; align-items: center; gap: 14px; width: 380px; height: 108px; padding: 10px 16px 10px 10px; border-radius: 26px; text-align: left; min-width: 0; flex: none; }
  .cc.first { width: 390px; }
  .l1 { display: flex; align-items: center; gap: 8px; }
  .dot { width: 3px; height: 3px; border-radius: 50%; background: currentColor; opacity: 0.6; flex: none; }
  .cv { position: relative; width: 62px; height: 88px; border-radius: 14px; overflow: hidden; flex: none; box-shadow: 0 6px 16px -6px rgba(0, 0, 0, 0.6); }
  .tx { display: flex; flex-direction: column; gap: 3px; min-width: 0; flex: 1; }
  .tx b { font-size: 1.1875rem; font-weight: 680; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .l1, .l2 { font-size: 0.9375rem; color: rgba(244, 246, 251, 0.72); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .go { flex: none; width: 38px; height: 38px; border-radius: 50%; display: grid; place-items: center; background: rgba(255, 255, 255, 0.1); transition: background 0.3s, transform 0.3s var(--spring); }
  .cc:focus .go { background: var(--ac); color: #fff; transform: scale(1.1); }
</style>
