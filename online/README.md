# Obsydyn Online

Zweite Website: Freunde, verschlüsselter Chat und Gruppen, Anrufe und Party (bis 5) mit Video und Bildschirm teilen, Familien-Ansicht, Demo unter `/?demo`. Siehe `PLAN.md` (Architektur, Sicherheit, deine Schritte zum Veröffentlichen) und `APP-CONTRACT.md` (Schnittstelle für die Obsydyn-App).

- `worker/` Cloudflare Worker + Durable Object + D1 (Tests: `npm test`)
- `web/` Svelte-5-Frontend (Tests: `npm test`, Typen: `npm run typecheck`)
- `scripts/` End-to-End-Lauf mit zwei Nutzern (`e2e.mjs`), Demo-Screenshots (`shots.mjs`), Veröffentlichen (`deploy.mjs`, Schritte in `PLAN.md`)

**Eigenen Server einrichten:** [Deutsch](../docs/wiki/Online-Einrichten.md) · [English](../docs/wiki/Online-Setup.md). Firebase im Detail (auch GitHub, Microsoft, Discord): [FIREBASE-ANLEITUNG.md](FIREBASE-ANLEITUNG.md).

Lizenz wie das Hauptprojekt (source-available).
