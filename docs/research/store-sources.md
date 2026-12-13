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
