<script lang="ts">
  import { tr } from './lang.svelte'
  import Icon from './Icon.svelte'
  type Opt = { v: string; l: string }
  let {
    label, desc = '', kind = 'info', value = '', options = [], on = false, pct = 0, icon = '', danger = false, disabled = false,
    onchange, onclick,
  }: {
    label: string; desc?: string; kind?: 'info' | 'toggle' | 'cycle' | 'slider' | 'button'; value?: string; options?: Opt[]; on?: boolean; pct?: number
    icon?: string; danger?: boolean; disabled?: boolean; onchange?: (v: string | boolean | number) => void; onclick?: () => void
  } = $props()

  const cur = $derived(options.find(o => o.v === value)?.l ?? value)
  function step(d: number) {
    if (disabled) return
    if (kind === 'cycle' && options.length) {
      const i = Math.max(0, options.findIndex(o => o.v === value))
      onchange?.(options[(i + d + options.length) % options.length].v)
    } else if (kind === 'slider') onchange?.(Math.max(0, Math.min(1, pct + d * 0.05)))
    else if (kind === 'toggle') onchange?.(d > 0 ? true : false)
  }
  function click() {
    if (disabled) return
    if (kind === 'toggle') onchange?.(!on)
    else if (kind === 'cycle') step(1)
    else onclick?.()
  }
</script>

<button class="srow" class:dis={disabled} class:danger data-f data-adj={kind === 'cycle' || kind === 'slider' ? '' : undefined} onclick={click} onadjust={(e: any) => step(e.detail)}>
  {#if icon}<span class="ico"><Icon name={icon} size={28} /></span>{/if}
  <span class="tx"><span class="l">{label}</span>{#if desc}<span class="d">{desc}</span>{/if}</span>
  <span class="ctl">
    {#if kind === 'toggle'}<span class="sw" class:on></span>
    {:else if kind === 'cycle'}<span class="cy"><Icon name="left" size={20} />{cur}<Icon name="right" size={20} /></span>
    {:else if kind === 'slider'}<span class="sl" style:--p="{pct * 100}%"><i style:width="{pct * 100}%"></i></span><span class="pc">{Math.round(pct * 100)}</span>
    {:else if kind === 'button'}<span class="bt">{tr(value)}<Icon name="right" size={20} /></span>
    {:else}<span class="val">{tr(value)}</span>{/if}
  </span>
</button>

<style>
  .srow { width: 100%; min-height: 84px; padding: 16px 28px; border-radius: 26px; display: flex; align-items: center; gap: 22px; text-align: left; background: rgba(255, 255, 255, 0.06); border: 1px solid var(--line); }
  /* focused: the bright card with dark text everywhere (the grey background used to win over the
     app-wide white one and left dark text on grey) */
  .srow:focus { background: linear-gradient(135deg, rgba(255, 255, 255, 0.95), rgba(232, 238, 255, 0.86)); color: #0a0c14; transform: scale(1.012); }
  .srow:focus .d, .srow:focus .bt, .srow:focus .val { color: rgba(10, 12, 20, 0.66); }
  .srow:focus .cy, .srow:focus .ico { background: rgba(10, 12, 20, 0.08); }
  .srow.danger:focus .l { color: #c0262d; }
  .srow:focus :global(.sw:not(.on)) { background: rgba(10, 12, 20, 0.2); }
  .srow.dis { opacity: 0.45; }
  .srow.danger .l { color: #ff9a9a; }
  .ico { width: 44px; height: 44px; display: grid; place-items: center; border-radius: 14px; background: rgba(255, 255, 255, 0.09); flex: none; }
  .tx { display: flex; flex-direction: column; gap: 4px; flex: 1; min-width: 0; }
  .l { font-size: 1.3125rem; font-weight: 600; }
  .d { font-size: 1rem; color: var(--dim); line-height: 1.35; max-width: 760px; }
  .ctl { display: flex; align-items: center; gap: 16px; flex: none; }
  .cy { display: flex; align-items: center; gap: 14px; font-size: 1.1875rem; font-weight: 650; padding: 8px 14px; border-radius: 22px; background: rgba(255, 255, 255, 0.09); min-width: 170px; justify-content: space-between; }
  .bt { display: flex; align-items: center; gap: 10px; font-size: 1.1875rem; font-weight: 650; color: var(--dim); }
  .val { font-size: 1.1875rem; font-weight: 600; color: var(--dim); }
  .pc { font-size: 1.125rem; font-weight: 650; width: 34px; text-align: right; }
</style>
