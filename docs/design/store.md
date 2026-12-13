# Store: design

The Store tab is a console-style shop window. Obsydyn never sells anything: every "buy" is a hand-off to the
store or launcher that sells the game.

## Pages

- **Discover** (the tab): a featured banner (biggest Steam discounts and top sellers, trailer when Steam has one),
  a "From your wishlist" row (only when something on it is cheaper, free or just out), Recently viewed, Free now
  (Epic, Steam and other stores), On sale, Top sellers, New releases, Coming soon, Deals in other stores
  (GOG, Humble, Fanatical, Epic ...) and a genre row.
- **Wishlist**: every wishlisted game with a badge (-NN%, Free, Out now, Soon), sort chips, and Y to remove.
- **Free**: all free games, filter by store.
- **Search** (overlay): on-screen keyboard, filters (price, store, platform, controller, not in library) and sorting.
  With an empty search a genre chip lists that genre's popular games.
- **Game page** (overlay): trailer, screenshots, description, user reviews, release date, price in the local
  currency, price per store (with the lowest price ever), "In your library", wishlist, "Open in" menu.

## Controller

A opens or presses, Y toggles the wishlist heart on any card (the existing `options` event), B goes back one level
(page chips -> Discover -> Home), LB/RB switch tabs. Rows scroll sideways, the focused card is centred. A hint bar at
the bottom shows what the focused item does (Enter, O, Esc when a keyboard is in use).

## Data (keyless, public)

| Source | Used for | Notes |
| --- | --- | --- |
| Steam `featuredcategories`, `storesearch`, `appdetails` | lists, search, details, local prices | already used |
| Steam `appreviews` / SteamSpy `appdetails` | review summary | Steam first, SteamSpy as fallback |
| CheapShark `deals`, `games` | other stores, price per store, lowest ever, free in other stores | USD, needs a descriptive User-Agent, rate limited: results are cached |
| SteamSpy `genre` | genre browse | about 1 request per second allowed, one request per genre per day |
| Epic `freeGamesPromotions` | free games | already used |

Only app ids, titles typed by the person and the country code (price currency) leave the PC.

## Storage

- Wishlist: per profile, `wish2` (JSON list with title, picture, store, last seen price). The old `wishlist` id list is
  kept in sync, so the daily alert and older versions keep working. Old ids are migrated when the list is first read.
- Recently viewed: per profile `store_recent` (20 entries).
- Network cache: `localStorage` (`obsydyn.store.v1:*`), stale-while-revalidate: cached data shows at once, a refresh
  follows when older than its lifetime, and the cached data stays when offline.

## Alerts

At startup (about 25 s in, at most every 6 hours) the wishlisted Steam games are checked once: price now, and
whether they came out. The pure rule `storex::judge` compares with the last seen price and returns
`cheaper`, `free` or `released`; the first sighting only remembers. Free games on Epic that match a wishlisted
title also count. One toast per run (grouped when several).
