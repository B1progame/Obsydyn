# Store sources

Checked 2026-12-13 with plain requests. All are public and keyless. Obsydyn sends only app ids, a game name the
person typed, the country code and the client name `Obsydyn/<version> (game launcher)`. Results are cached on the PC.

| Source | What Obsydyn gets | Limits |
| --- | --- | --- |
| Steam store API (`featuredcategories`, `storesearch`, `appdetails`) | lists (sale, top sellers, new, coming soon), search, details, price in the local currency | undocumented; about 200 requests per 5 minutes per IP. Lists are cached 20 min, details 6 h |
| Steam `appreviews` | review summary | answered with a redirect in tests, so SteamSpy `appdetails` is the fallback |
| CheapShark `/deals`, `/games`, `/stores` | deals and the price per store for Steam, GOG, Humble, Fanatical, Green Man Gaming, GamersGate, IndieGala, WinGameStore, Ubisoft, EA App, Gamesplanet, Voidu, GameBillet, Blizzard, Razer, 2Game, DLGamer, Noctre, DreamGame, Epic (35 store numbers), lowest price ever, free games in those stores | US dollars only; needs a descriptive User-Agent (a generic one is refused); asks clients to be gentle, so every answer is cached (deals 1 h, compare 6 h). Store logos are `img/stores/logos/<number - 1>.png` on its site |
| GOG catalog (`catalog.gog.com/v1/catalog`) | GOG's own price and discount for an exact title, in the person's currency; used when CheapShark has no GOG price | undocumented but public; fuzzy search, so only an exact title match is accepted |
| Epic `freeGamesPromotions` | this week's and next week's free games | one request per refresh; cached 30 min |
| SteamSpy `genre`, `appdetails` | most played games of a genre, review counts | about 1 request per second; one request per genre per 6 h |
| Prime Gaming, itch.io | not used | no keyless public feed for free games; scraping their pages is not clean |

## Instant Gaming

- No public or affiliate price feed was found for a keyless client. CheapShark's store list (35 stores) does not include it.
- `robots.txt` on instant-gaming.com disallows `/en/search/` and the other language search paths, `/?q=`, `/?query=`, `/tools/`
  and `/user/`. Reading search results automatically would go against it. A terms page could not be fetched
  (the guessed address returned 404), so the terms were not confirmed either way.
- Decision: no scraping. The game page has a row "Check price on Instant Gaming" that opens
  `https://www.instant-gaming.com/en/search/?q=<name>` in the person's browser (a normal visit by the person, not
  automated access), with no price shown, and a line that it is a key reseller. If Instant Gaming offers a partner
  feed later (their partner program is by application), it can be added as one more `Offer` in `storex::compare`.

## Sources

- https://apidocs.cheapshark.com/ (deals, games, stores, User-Agent rule)
- https://catalog.gog.com/v1/catalog (GOG catalog, seen in use by gog.com)
- https://store.steampowered.com/api/ (Steam store endpoints)
- https://steamspy.com/api.php (SteamSpy)
- https://www.instant-gaming.com/robots.txt

## Round 2: Instant Gaming, read automatically (checked 2026-12-13)

- robots.txt disallows search (`/en/search/` and its translations, `/?q=`, `/?query=`), account, cart, `/tools/`, `/*/docs/api`, `/affgames/`, `/igr/` and similar. It does NOT disallow product pages or the sitemaps, and it lists `Sitemap: https://www.instant-gaming.com/sitemap_ig.xml`.
- Terms of Use (`/en/terms-of-use/`, English, 2023 version): about buying Codes. No clause about crawlers, robots or automated access was found (searched for robot, scrap, crawl, automat, extract, bot). The only restriction near "extract" is about the site's software ("extract the source code"). No public price feed or affiliate API was found without joining their affiliate programme (it needs an account, so not used).
- Therefore Obsydyn reads, within robots.txt: the sitemap index (kept 4 days on disk), the product sitemaps (French URLs `/fr/<id>-acheter-<slug>/`), and ONE product page when a game page is opened (price kept 3 hours in memory plus 3 hours in the UI cache).
- The price is read from the page's schema.org Offer (`itemprop="price"` and `"priceCurrency"`, EUR), with JSON-LD as a second try. Product JSON-LD is not present, only a BreadcrumbList, so microdata is the source.
- Matching: the title's slug must be followed by `pc` (no console keys, no DLC or editions), Steam keys preferred, then the lowest id. If nothing matches, the "Check price on Instant Gaming" search button stays.
- Politeness: User-Agent `Obsydyn/<version> (game launcher)`, no cookies, nothing about the person, at most one request every 3 seconds, only `https://www.instant-gaming.com/` addresses are fetched, sizes are capped, ids and slugs are validated, and the price must be a number under 1000.
- The product page is behind Cloudflare; a plain request with that User-Agent returned 200 in testing. If Cloudflare ever blocks it, the row falls back to the search button (no workaround is attempted).

## Round 2: other sources checked

- PC Game Pass: `catalog.gamepass.com/sigls/v2` (list of product ids) plus `displaycatalog.mp.microsoft.com/v7.0/products` (titles). Keyless, about 520 titles. Used for the "Included with Game Pass" tag, cached 3 days.
- GOG catalog: pictures (`screenshots`, with `{formatter}`), used for games not on Steam.
- Steam appdetails: `screenshots`, `movies[].thumbnail`, `achievements.total`, `ratings.pegi/usk`, `dlc`.
- GOG giveaway filter (`price=between:0,0`) returned 0 results, and Prime Gaming / itch.io / Ubisoft+ / EA Play have no keyless public list, so they were not added.
