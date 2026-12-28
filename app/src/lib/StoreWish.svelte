<script lang="ts">
  import HintText from './HintText.svelte'
  // Everything on the wishlist, with what is new about each game. Y on a card takes it off.
  import StoreCard from './StoreCard.svelte'
  import Icon from './Icon.svelte'
  import { wishlist, badgeOf, setTarget, type Pick, type Wish } from './storedata.svelte'
  import AskText from './AskText.svelte'
  import { parseTarget } from './wishtarget'
  import { tr, tf, raw, locale } from './lang.svelte'
  import { toast } from './state.svelte'
  let aim = $state<Wish | null>(null)
  // as the language writes it, without grouping so the typed value reads back
  const money = (cents: number) => (cents / 100).toLocaleString(locale(), { minimumFractionDigits: 2, useGrouping: false })
  function saveTarget(v: string) {
    const w = aim!
    if (!v) { setTarget(w.id, null); return }
    const c = parseTarget(v)
    if (c === null) toast('That is not a price')
    else setTarget(w.id, c)
  }
  let { onpick, onrefresh, onbrowse }: { onpick: (p: Pick) => void; onrefresh: () => void; onbrowse: () => void } = $props()
  type Sort = 'added' | 'news' | 'name' | 'price'
  const SORTS: [Sort, string][] = [['added', 'Recently added'], ['news', 'News first'], ['name', 'Name'], ['price', 'Lowest price']]
  let sort = $state<Sort>('added')
  const rank = (w: Wish) => { const b = badgeOf(w); return b ? ['free', 'new', 'sale', 'soon'].indexOf(b.kind) : 9 }
  const list = $derived.by(() => {
    const l = [...wishlist()]
    if (sort === 'added') l.sort((a, b) => b.added - a.added)
    else if (sort === 'news') l.sort((a, b) => rank(a) - rank(b) || b.off - a.off || b.added - a.added)
    else if (sort === 'name') l.sort((a, b) => a.title.localeCompare(b.title))
    else l.sort((a, b) => (a.cents < 0 || a.soon ? 1e9 : a.cents) - (b.cents < 0 || b.soon ? 1e9 : b.cents))
    return l
  })
  const news = $derived(list.filter(w => { const b = badgeOf(w); return b && b.kind !== 'soon' }).length)
  const pick = (w: Wish): Pick => ({ id: w.id, title: w.title, store: w.store, sub: w.soon ? 'Coming soon' : w.store, img: w.img, small: w.small, url: w.url, price: w.soon ? 'Soon' : w.price, cents: w.cents, off: w.off, tag: '' })
  // when a card leaves the list, focus moves to its neighbour instead of getting lost
  function removed(e: Event) {
    const el = (e.target as HTMLElement).closest('.cell') as HTMLElement
    const nb = (el.nextElementSibling ?? el.previousElementSibling) as HTMLElement | null
    setTimeout(() => nb?.isConnected && (nb.firstElementChild as HTMLElement | null)?.focus({ preventScroll: true }), 80)
  }
</script>

{#if list.length}
  <div class="fh">
    <div class="h2">Wishlist</div>
    <span class="sum">{list.length} {list.length === 1 ? 'game' : 'games'}{#if news}, {news} with news{/if}</span>
    <button class="chip plain rf" data-f data-hint="tabs" onclick={onrefresh}><Icon name="refresh" size={20} />Check prices</button>
  </div>
  <div class="chips">{#each SORTS as s}<button class="chip plain" class:on={sort === s[0]} data-f data-hint="tabs" onclick={() => (sort = s[0])}>{s[1]}</button>{/each}</div>
  <div class="grid" onoptions={removed}>
    {#each list as w (w.id)}
      <div class="cell">
        <StoreCard it={pick(w)} badge={badgeOf(w)} {onpick} />
        {#if w.id.startsWith('steam:')}<button class="chip plain" data-f onclick={() => (aim = w)}>{w.target ? tf('Target: {0}', raw(money(w.target) + (w.targetCur ? ' ' + w.targetCur : ''))) : tr('Target price')}</button>{/if}
      </div>
    {/each}
  </div>
{:else}
  <div class="empty">
    <span class="ic"><Icon name="heart" size={48} /></span>
    <div class="h2">Your wishlist is empty</div>
    <div class="lead"><HintText text="Press [y] on any game, or choose Wishlist on its page. Games that get cheaper, free or come out are shown here and in a notice when Obsydyn starts." /></div>
    <button class="btn primary" data-f data-default onclick={onbrowse}><Icon name="bag" size={24} />Browse the Store</button>
  </div>
{/if}
{#if aim}<AskText title={tr('Target price')} desc={tr('You are told when the price is this or lower. In the currency the Store shows.')} value={aim.target ? money(aim.target) : ''} placeholder="9.99" onsave={saveTarget} onclose={() => (aim = null)} />{/if}

<style>
  .cell { display: flex; flex-direction: column; align-items: center; gap: 10px; }
  .fh { display: flex; align-items: baseline; gap: 24px; flex: none; margin-left: 6px; }
  .sum { font-size: 1.125rem; color: var(--faint); }
  .rf { margin-left: auto; align-self: center; display: inline-flex; }
  .chips { display: flex; gap: 10px; flex-wrap: wrap; margin-left: 6px; flex: none; }
  .grid { display: flex; flex-wrap: wrap; gap: 38px 26px; padding: 22px 34px; margin: -22px -34px; }
  .empty { display: flex; flex-direction: column; align-items: flex-start; gap: 18px; margin: 60px 0 0 6px; max-width: 760px; }
  .ic { width: 96px; height: 96px; border-radius: 50%; display: grid; place-items: center; background: rgba(255, 255, 255, 0.07); border: 1px solid var(--line); color: #ff8fb1; }
  .empty .lead { margin-left: 0; }
</style>
