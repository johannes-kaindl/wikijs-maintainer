# AGENTS — wikijs-maintainer

Obsidian-Plugin, das einen Ordner des Vaults per **GraphQL** mit einer **Wiki.js-2.x**-Instanz synchronisiert. Eigenständiges Repo nach Dach-Konvention (PROF-OBS-09).

## Status

**Im Community Store** (gelistet seit 2026-08-12, `community.obsidian.md/plugins/wikijs-maintainer`); die aktuelle Version steht in `manifest.json`, der Verlauf in `CHANGELOG.md`. Floor 1.15.1, Einstellungsseite nur deklarativ (`getSettingDefinitions()`, kein `display()`). Sync-Kern (`sync-plan`/`snapshot`/`transform`/`links`/`paths`/`diff`), GraphQL-Client gegen das gemessene Schema (`docs/LAB.md`), Commands, Status-Ansicht, Konflikt-, Entfernen- und Import-Dialog, i18n DE/EN. GUI-Smoke `npm run smoke:gui` gegen den Wiki.js-Stub (`--live` gegen die echte Instanz).

**Obsidian-CLI:** vier lesende Befehle (`status`, `plan`, `import-preview`, `test-connection`) gebaut und am echten CLI gegen einen Platzhalter-Dienst bewiesen (44/44, 2026-12-04), ungetaggt; Release liegt beim Dach. Code: `obsidian-kit/src/apps/wikijs-maintainer/obsidian/cli.ts`; schreibende Befehle gibt es noch nicht.

**README bebildert (Skill `readme-shots`):** vier Bilder unter `docs/images/`, Treiber `scripts/shots.ts` + Fixture unter `docs/images/fixture/`, Vertrag in `docs/images/README.md`. Zwei Funde beim Aufnehmen dort dokumentiert: die Status-Ansicht zeigt ungefiltert alle Wiki-Seiten (Bild filtert im Render auf `zz-shots`), und `settings.png` hätte ohne Platzhalter die echte Wiki-URL samt Anfang des echten API-Schlüssels gezeigt.

Der erste Lauf gegen ein echtes Obsidian und die echte Instanz fand drei Fehler, die 194 grüne Unit-Tests nicht sehen konnten — alle drei behoben:
1. `pages.update` verlangt `content` und `tags`, obwohl das Schema sie als optional führt: **jedes Depublizieren schlug fehl** (`docs/LAB.md` § Nachtrag).
2. Die Abschluss-Meldung des Sammel-Pushs nannte nur die Anzahl der Fehler, nicht ihre Ursachen — der Fehler oben war dadurch von außen nicht auffindbar.
3. Der Client stufte abgelehnte Schlüssel korrekt als `auth` ein, aber die Oberfläche las die Einstufung nie und zeigte das nackte Wort „Forbidden". Eine Klassifikation, die in keiner Meldung ankommt, ist keine.

Bedienung und Grenzen: `README.md`; Prüfliste gegen echtes Obsidian + echte Instanz: `docs/SMOKE.md` (die automatischen Punkte fährt der Treiber, der Rest bleibt Handarbeit, weil er an visueller Beurteilung hängt). Releases auf Forgejo (Quelle) und GitHub, beide öffentlich. Der lokale Vorlauf zum Store-Review ist `npm run lint` und `tools/store_lint` im Dach.

**Für jede weitere Version gilt:** ein neues GitHub-Release wird erfasst, aber der Review **läuft nicht von selbst an** — er muss im Developer Dashboard als Rescan angestoßen werden (Skill `store-rescan`). Fällt er durch, verschwindet das Plugin binnen 24 h aus der Suche, nicht nur die Version.

**0.1.0 gibt es nicht als öffentliches Release:** die Historie wurde vor dem Öffentlichmachen neu aufgesetzt (der Vorgänger nannte an mehreren Stellen die private Instanz), und der zugehörige Tag wurde dabei entfernt. Verbindliche Spec: `2026-08-09-wikijs-gesamt-design.md`, Abschnitte 2 (Plugin-Architektur) und 3 (Sync-Semantik) — sie liegt in einem privaten Repo des Maintainers. Plan: Vault-Cockpit `_SDD/2026-08-09-wikijs-maintainer-mvp.md`. Specs und Pläne liegen im Vault-Cockpit unter `_SDD/` (CORE-META-14).

Das Plugin ist Teil eines größeren Vorhabens; die zugehörige Wiki.js-Instanz und ihr Deployment leben in einem eigenen, nicht öffentlichen Repo.

Das gegen die laufende Instanz gemessene GraphQL-Schema (statt aus der Doku abgeleitet) steht in `docs/LAB.md` — Task 8 (GraphQL-Client) zitiert diese Datei, nicht die Wiki.js-Online-Doku.

## Verbindlicher Rahmen

Es gilt das Dach-`AGENTS.md` (`../../AGENTS.md`, wird automatisch geladen): Kit-first (`REGISTRY.md` vor jeder Neuentwicklung prüfen), `UI-STANDARD.md` vor UI-Arbeit, eigener Release-Takt, Release-Infra über Skill `plugin-release-setup`, Test-Setup über Skill `obsidian-plugin-test-pattern`.

## Tragende Entscheidungen (aus der Spec)

1. **Pure Core / dünne Schale.** Die gesamte Sync-Logik lebt im Kit unter `obsidian-kit/src/apps/wikijs-maintainer/core/` ohne Obsidian-Import (hier vendort nach `src/vendor/kit-app/wikijs-maintainer/core/`, `npm run check:pure` erzwingt das). Die Obsidian-Schicht (`obsidian/`) macht Datei-I/O, Commands, UI.
2. **Snapshot-basiert.** Pro gesyncter Seite eine JSON-Datei im Plugin-Datenordner (`snapshots/<hash>.json`); `data.json` bleibt für Settings. Ein defekter Snapshot reißt nicht den Bestand mit. Der Snapshot trägt drei Teile: lokaler Rohinhalt, gepushte (transformierte) Fassung, Remote-`updatedAt`.
3. **Drift-Guard vor jedem Push.** Leichter `updatedAt`-Query unmittelbar vor dem Schreiben; bei Abweichung kein Push, sondern Diff.
4. **Alles im Plugin.** GraphQL über `requestUrl`, keine externen Helfer.
5. **Ein Vault = eine Wiki-Instanz.** Kein Profil-Konzept.
6. **MVP = Text.** Bilder/Assets sind V2, voller Zwei-Wege-Merge ist V3 — die Snapshots ab Tag 1 sind genau die Basis dafür.

## Kit-first-Anker

Seit Welle 41 liegt der gesamte Plugin-Code im Kit (`obsidian-kit/src/apps/wikijs-maintainer/`, Tests dort unter `tests/apps/wikijs-maintainer/`); im Repo stehen `src/main.ts` (ruft `mountWikijsMaintainer`), Manifest, `styles.css` (Kopie von `WIKIJS_MAINTAINER_CSS`), Doku, Treiber und ein Verdrahtungstest. Eine Fachänderung geht deshalb über einen Kit-Branch, Kit-Gate, Tag und Neu-Vendoring. Vendoring aus `../obsidian-kit` und `../../../libs/code-kit` (verbatim, Re-Sync über `tools/sync-kit.sh`, Pins und Modulliste in `tools/kit-sync.json`, nie von Hand editieren).

**Bewusst nicht übernommen:** `endpoint_config` — das ist die LLM-Endpunkt-Form; hier reichen URL + API-Key.

## Commands

- `npm run gate` — voller Gate: `lint` + `typecheck` + `typecheck:test` (src + tests) + `typecheck:scripts` + `test`
  + `check:pure` + `build`. Vor jedem Commit erwartet.
- `npm run dev` — esbuild-Watch-Build.
- `npm test` — `check-no-abs-paths` + vitest.
- `npm run lab:wikijs` — Sondier-Skript gegen eine laufende Wiki.js-Instanz (GraphQL-Schema-Gegenprobe; braucht `WIKIJS_URL` + `WIKIJS_TOKEN` in der Umgebung).
- `npm run smoke:gui -- --port <port>` — GUI-Smoke in einer **Zweitinstanz** (eigenes `--user-data-dir`, eigener Port, Lock für den Port) gegen den Staging-Vault `wikijs-maintainer` und den lokalen Wiki.js-Stub (`scripts/demo-wikijs.ts`), mit `--live` gegen die echte Wiki.js-Instanz (CORE-TEST-02 b). `--port` ist Pflicht, es gibt keinen Standard (9222 ist die reguläre Instanz, die niemand anfasst). Der Treiber zählt in vier Zuständen: fehlt bei `--live` die Gegenstelle (Wiki-URL und API-Schlüssel), ist jeder Punkt „nichts gemessen“ und der Exit 1. Er legt nur Seiten unter `zz-smoke-` an und räumt sie samt Snapshots wieder ab. Details und Fallen: `docs/SMOKE.md`, Kopfkommentar in `scripts/gui-smoke.ts`.
- `npm run deploy` — Build ins Vault kopieren (`OBSIDIAN_PLUGIN_DIR` setzen). **Danach lädt Obsidian das Plugin nicht von selbst neu** — der Smoke-Treiber tut das zu Beginn selbst, von Hand geht es über disable/enable.
- `tools/sync-kit.sh` — Kit-Module neu vendorn.

## Struktur

- `src/main.ts` — Verdrahtung: `mountWikijsMaintainer(this)`.
- `src/vendor/kit-app/wikijs-maintainer/` — die vendorte App: `core/` (rein; die GraphQL-Abfragen liegen in `src/vendor/kit/wikijs-api.ts`), `obsidian/` (Controller, Client, Settings-Tab, Status-View, Modals), `strings.ts` (DE/EN, EN kanonisch, PROF-OBS-07), `styles.ts`, `index.ts`.
- `src/vendor/kit` + `src/vendor/kit-obsidian/` — verbatim vendorte Kit-Module, die die App braucht.
- `tests/main.test.ts` — Verdrahtungstest samt Wächter, dass `styles.css` die Kit-Konstante trägt.

