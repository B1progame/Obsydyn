# Obsydyn reports (Cloudflare Worker)

Obsydyn can send an anonymous report once a week, only when the person turned it on
(first start, or Settings, Privacy). It says which launchers were found on the PC and how many
of their games can start, so support for more launchers can be added where it matters.

A report holds: app version, operating system (and Linux distribution id), and per launcher
source: found or not, number of games, number that cannot start, plus the total of games and of
games added by hand. No names, no game titles, no paths, no account, no device or install ID.
The Worker stores no IP address.

## Deploy (free plan)

```
cd telemetry/worker
npx wrangler login
npx wrangler deploy
```

Wrangler prints the address, for example `https://obsydyn-telemetry.<you>.workers.dev`.
Build the app with that address, otherwise the app sends nothing:

```
$env:OBSYDYN_TELEMETRY_URL = "https://obsydyn-telemetry.<you>.workers.dev/v1/report"
cd app; npx tauri build
```

## Read the numbers

In the Cloudflare dashboard, Workers Analytics Engine, or with the SQL API
(an API token with Account Analytics Read):

```sql
-- launchers people have, and how many of their games cannot start yet
SELECT blob5 AS source, blob6 AS found, SUM(_sample_interval) AS reports,
       SUM(double1 * _sample_interval) AS games, SUM(double2 * _sample_interval) AS failing
FROM obsydyn_reports
WHERE blob1 = 'source' AND timestamp > NOW() - INTERVAL '30' DAY
GROUP BY source, found ORDER BY reports DESC
```

Free plan: 100,000 data points a day; a report writes about 15.
