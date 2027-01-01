# Changelog

All notable changes to this plugin. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), versioning according to [SemVer](https://semver.org/).

## [Unreleased]

## [0.8.1] — 2027-01-01

### Changed

- The record of saved API keys on each device is now kept up to date per entry. In some cases you are asked to enter one again.

### Fixed

- After you unpublished or deleted a page in the removal dialog, a later run still asks before it creates a renamed and edited note as a new page. Until now only the same run asked; the next one published the note again without a question. This applies to pages removed from this version on.
- A push leaves `[[…]]` in inline code and in formulas as it is, for example `[[ -f file ]]` in a shell command. Until now the brackets were removed from the page without a question.

## [0.8.0] — 2026-12-30

### Changed

- If `data.json` is there but cannot be read (damaged or half synced), the plugin does not start. Until now it started with default settings. The file stays as it is. A notice names it and offers “Start over with default settings”, which keeps the damaged file under another name. As soon as a readable version arrives, for example from Obsidian Sync, the plugin starts by itself.
- Text from the wiki stays text in your notes: queries and commands of other plugins, such as Dataview or Templater, in a page you pull or import are not run. In rare places an invisible character (U+2060) is added for this. It is never sent to the wiki, not even when you change the note right next to it.

### Fixed

- A page you pull counts as synced only once its text is saved in your note. Until now Obsidian could save the older text over it, and the next sync offered to push that older text to the wiki. If the note cannot be saved, the message says so and names the note.
- A note that was renamed and edited, or renamed while its page changed in the wiki, no longer creates a second page without a question. The push names the page that has lost its note, says whether that page was set to unpublished or is gone, and whether the new one will be published. In “Push all changes” the question can also stop the rest of the run. The command line action `plan` names such pages. **Limit:** after you unpublish or delete the page in the removal dialog, a later push no longer knows that the note came from it and does not ask.
- If Obsidian saves an open note at the moment the plugin writes into it, for example because you switch to another note, a pulled text is no longer lost. When a note is shown in two views, the one you type in saves first.
- A note that is not stored as UTF-8 text, for example in Latin-1, is no longer changed, and the message says why. Until now pulling a page into it replaced its umlauts and other special characters for good.
- Pulling a page beside a numbered list no longer changes the numbers of your own lines. Until now `24. December` could become `6. December`.
- A change that shortens the properties of an open note, or that concerns the property your cursor is in, now reaches the note.
- If a settings change cannot be saved, for example on a full disk, a notice says so. Until now it was lost without a message when Obsidian closed.
- Settings are no longer lost or overwritten without a notice in a few rare cases, for example when a damaged settings file arrives from another device.
- A wiki address that cannot be read gets a message that says so.
- Your API key stays in use after a device with an older version of the plugin saves the settings, also after the next start. Until now this device could then fall back to an older key or show an empty field.
- A key that another device’s settings file brings in plain text for another server is kept next to the one stored here, not written over it.
- The result of an earlier connection test disappears as soon as you type a new API key.
- Command line: a control character in an answer can no longer clear the terminal or cover earlier lines.

### Security

- The API key now belongs to the wiki server it was entered for, and each device decides which stored key it uses. If another device changes **Wiki URL** to another server, the key stored here is not used for it, and a notice asks for the key of that server. If you change the address on this device, the key moves with it. Removing the key applies to the device on which you remove it. **Limits:** a key you enter for the new server replaces the former one on this device. A settings file from a version that kept the key in plain text brings a removed key back.
- On the desktop a request that carries data no longer follows a redirect to another server; it stops with an error. Enter the final address of your wiki as **Wiki URL**.
- Error messages no longer repeat the address of the wiki as typed, with a user name or password in it, and a failed request on the phone no longer quotes such a value from the message of the system.

## [0.7.0] — 2026-12-25

### Added

- The help row in the settings has a new button, “Request a feature”.

### Changed

- The command that opens the sidebar is now called “Open sidebar”; your shortcut stays.
- **Settings page:** the settings open as one overview with sections and a short value per row. The time limit is a number field instead of a slider; your stored value is kept.
- Settings page grouped into sections with a native folder picker, a masked API key row and an inline connection test; the timeout field now stores exactly what it shows.

### Fixed

- A title, description, tags or visibility changed in the wiki are no longer reset silently by the first push after a pull. The pull names what still differs, and the push asks before it overwrites it. In 0.6.0 this could publish a page again that had been set to unpublished in the wiki. The same applies to “Import existing wiki pages” with “Wiki wins”. Pages you fetched with 0.6.0 or earlier are covered as well: their first push compares them once and asks, instead of publishing a hidden page or clearing its description and tags.
- If the keychain cannot be read when Obsidian starts, saving another setting no longer deletes the stored API key.
- “Keep local” in the conflict dialog writes nothing if the page changed again while the dialog was open.
- Pulling a new wiki page keeps its description, tags and unpublished state, so the next push no longer clears them or publishes the page.
- “Adopt page” also compares title, description, tags and visibility. Removing a note no longer touches a different page that now sits under its path, and the push report names blocked pages.
- Deleting or unpublishing a page now says first whether it was changed in the wiki since your last sync; if it changes while the dialog is open, nothing is written.
- If the wiki does not answer in time while the plugin writes a page, the message now says that the page may already have been changed and that you should check the sync status before you push again.
- New pages get file names that follow the filename policy; the wiki title is kept in the note where the file name differs.
- Legacy snapshots are also found when the configured folder uses decomposed (NFD) names.
- If the keychain cannot store the API key later, it is no longer written into `data.json`; a key that was already there stays, and the settings say so.
- A snapshot copy that another device left unfinished in a synced snapshot folder is no longer repeated on this device.
- Blanks around the wiki URL are ignored.

### Security

- Security fix: the Wiki.js token is no longer sent over plain http to a foreign host without your explicit per-host permission. The conflict dialog now defaults to Cancel on Enter, and Keep local is marked as destructive.

### Known limits

- If another device still runs version 0.6.0 or earlier and saves its settings, this device can use an older API key after the next start, without a notice, if the keychain still holds one; otherwise the key field is empty. Enter the API key again in both cases, and update the plugin on all devices.

## [0.6.0] — 2026-12-06

### Added
- **Commands for the Obsidian command line** (Obsidian 1.12.2 or newer): `wikijs-maintainer:status`, `wikijs-maintainer:plan` (what a push or pull would do per page), `wikijs-maintainer:import-preview` (what an import of existing wiki pages would create and replace) and `wikijs-maintainer:test-connection`. All of them only read: nothing is written to the vault or the wiki, pushing, pulling and importing stay in the app. `plan` and `import-preview` also leave a pending copy of the snapshots into a newly set snapshot folder to the app. Answers carry neither the API key nor the wiki URL, and error messages are the plugin's own words, never the text of the server.

### Changed
- The plugin's code now lives in obsidian-kit (app `wikijs-maintainer`); the plugin vendors it. Nothing changes in what you see or in your settings and sync snapshots. Kit pins move to obsidian-kit 0.132.0 and code-kit 0.112.0.

## [0.5.0] — 2026-12-02

### Changed
- **The plugin now requires Obsidian 1.15.1 or newer** (before: 1.11.4). On an older version Obsidian keeps offering the last release that fits it. The settings page is drawn from Obsidian's declarative settings only.
- Kit pins move to obsidian-kit 0.116.0 and code-kit 0.97.0 (before: 0.108.0 and 0.88.0). Settings are read with `validateSettings` of the kit: a value of the wrong type falls back to its default, and the request timeout is kept between 5 and 120 seconds. Tags given as one comma-separated text are split with `splitList`.
- Requests to the wiki go through the kit's `requestWithTimeout`: if a network error message ever quoted the API key, the key is masked before the message is shown.

### Fixed
- **Pulling or importing into a folder whose capitalisation differs from the wiki path** (wiki `netzwerk/dns`, vault folder `Netzwerk`) writes into the folder you already have, instead of asking Obsidian for a second folder in lower case. A file that lies where a folder is needed is reported as the error of that page.

## [0.4.6] — 2026-11-24

### Fixed
- **A page whose title or description is only a clock time (`9:30`, `14:55`) keeps it as text in the imported note.** Import and pull wrote the bare text into the properties, and Obsidian 1.15.0 reads it as a number (14:55 becomes 895), so the next push would have sent the number to Wiki.js. The value is now written in quotes (kit `frontmatter` 0.108.0).

### Changed
- Kit pins move to obsidian-kit 0.108.0 and code-kit 0.88.0.

## [0.4.5] — 2026-11-24

### Fixed
- **A page description with a line break no longer tears the properties of the imported note.** Import and pull wrote title and description from Wiki.js into the note's properties as they were; a line break in the description ended the value early and left the rest of it as stray lines in the properties block. The value is now written quoted on one line and reads back unchanged (obsidian-kit 0.96.0).

### Changed
- Kit pins move to obsidian-kit 0.106.0 and code-kit 0.87.0.

## [0.4.4] — 2026-11-15

### Changed

- **A note with an empty front matter block (`---` directly followed by `---`) is pushed without those two lines, and a note whose closing line is `---` followed by a space is read as having no front matter block** (the shared reader of `obsidian-kit` 0.90.0; before, the empty block went to the wiki as text and the closing line with a space still closed the block). Obsidian reads both the same way. The kit pins are now `obsidian-kit` 0.93.0 and `code-kit` 0.73.0.
- **The conflict dialog (Keep local, Keep remote, Cancel) now uses the shared choice dialog of `obsidian-kit` 0.83.0, like the removal question.** The line diff, the texts, the order of the buttons and the main button (Keep local) stay as they were; closing the dialog with Esc or a click outside still means Cancel, nothing is written. The buttons now sit in Obsidian's standard button row of a dialog.

## [0.4.3] — 2026-11-11

### Changed

- **The "Removed locally" question (Unpublish, Delete, Keep) now uses the shared choice dialog of `obsidian-kit` 0.76.0.** Texts, order of the buttons, the main button (Unpublish) and the way to cancel stay as they were: closing the dialog with Esc or a click outside still means Keep, never Unpublish or Delete. The buttons now sit in Obsidian's standard button row of a dialog. The conflict dialog with the line diff is unchanged.

## [0.4.2] — 2026-10-18

### Changed

- Internal housekeeping: the shared kit libraries were updated (obsidian-kit 0.63.0, code-kit 0.31.0). The changes in between (a copy button on the thinking block, a text-area suggester, Claude as a language-model provider, LM Studio detection from model metadata, kit texts for image, OCR and audio errors) touch no part this plugin shows; what changes visibly for you is listed separately.
- **A `wiki_path` anchor with a NUL byte, or with a segment that is `.` or `..` once spaces are trimmed (`a/.. /b`), is now ignored** like any other unusable anchor, and the path is derived from the file name instead. The rule comes from the shared kit now; an anchor that was fine before stays fine.

## [0.4.1] — 2026-10-16

### Fixed

- **A wiki page whose path holds a `ß`, an umlaut or capital letters keeps its path across import, pull and the next push.** The push derives the wiki path from the file name (`email-sicherheitsmaßnahmen` became `email-sicherheitsmassnahmen`), so the old page showed as removed locally and a second one as new. A note whose file name does not map back to its wiki path now carries a `wiki_path` line in its frontmatter (written by *Import existing wiki pages* and by pulling a new page), and that path is used from then on. Notes without the line behave as before. Because the path is fixed by the line, renaming such a note no longer moves its wiki page; remove the `wiki_path` line to let the file name decide again.

## [0.4.0] — 2026-10-14

### Added

- **Renaming a note now moves its wiki page instead of creating a new one and offering to unpublish the old one.** A note whose text is identical to a tracked page's last pushed text, with exactly one such candidate on each side and the wiki page unchanged since, shows as *Renamed locally* with a **Move** button; moving keeps the page id, its history and its place in the wiki. Anything less clear-cut (edited while renaming, two identical candidates, an empty note) stays as *New* plus *Removed locally*, so you decide. The wiki's `move` mutation has only been exercised against the test stub, not against a real instance yet.
- **New command *Import existing wiki pages*.** Attaching the plugin to a wiki that already has pages used to leave every page blocked as occupied. The command creates a note for each wiki page you do not have yet and writes its snapshot, so the whole wiki starts as unchanged; for notes that already lie on a wiki page you choose *Import new only* or *Wiki wins* after a report. It never writes to the wiki. Imported notes carry the page's title, description and tags as frontmatter (and `wiki_published: false` for an unpublished page), so the first push after the import does not wipe them or publish a hidden page.
- **New button *Test connection* in the settings** lists the pages of your configured locale, so a wrong URL or API key shows up right there.
- **Status view: every row shows its state as an icon, not only as text** (check = nothing to do, triangle = action pending, cross = blocked), the empty view says what to do next, and *Discard snapshot* asks for confirmation first.
- **Push all changes now asks for confirmation** with the number of pages before it writes to the wiki. Nothing is asked when there is nothing to push.
- **New setting *Snapshot folder*: keep the sync snapshots in your vault so they travel with it.** The snapshots are the only proof that a wiki page is yours; they used to live in the plugin folder, which is not synced, so the same vault on a second device showed every page as occupied. Set a vault folder (for example `.wikijs-snapshots`) and the existing snapshots are copied there on the next load (the originals stay). Empty by default: nothing changes until you set it. The folder holds a second copy of each page's local text.
- **New setting *Required frontmatter fields*: pages that lack them are blocked before the push.** List the frontmatter keys every page must carry (for example `seitentyp, pruefzyklus`). A page where one is missing or empty shows as blocked in the status view with the field name, has no Push button, and *Push all changes* skips it and counts it as blocked. Empty by default, so nothing changes until you set it.
- **Frontmatter field `wiki_published` controls whether a page is visible in the wiki.** Before, every push set the page to published, so a page you had deliberately unpublished went back online on the next push that changed anything. With `wiki_published: false` the page is created hidden and stays hidden across later pushes; without the field nothing changes (published). A value that is neither a clear yes nor a clear no (a typo) keeps the page hidden rather than publishing it.

### Fixed

- **The status view no longer dead-ends when loading fails.** It showed the raw error text and no way to retry; it now explains the problem the same way the commands do (a rejected key says so instead of "Forbidden") and offers a Refresh button.
- **Pages are now identified by locale and path together.** A wiki can hold the same path in several languages (for example `home` in English and German), and the plugin keyed pages by path alone: one page overwrote the other in the sync plan and a push could target the page of the wrong language. The plugin now only sees pages of the configured **Wiki locale** and tells them apart from other locales. If your existing pages live in a different locale than that setting, they no longer appear as the same page: set **Wiki locale** to the locale they live in.

- **The status view no longer shows every row twice when it refreshes while a refresh is still running.** Two overlapping refreshes (opening the view and clicking Refresh on a slow wiki, or toggling *Show unchanged*) both cleared the view first and both appended afterwards, so you could click Push twice on the same row. Only the most recently started refresh draws now.

- **A pulled note keeps its wiki path when you push it back.** Pulling named the file after the page title, while pushing derives the wiki path from the file name; wherever the title did not slugify to the last path segment, the next push moved the page to a different path and offered to unpublish the original. The pulled file is now named after the title only when it maps back to the same path, otherwise after the last path segment. Paths with characters outside `a-z`, `0-9` and `-` (for example `ß`) still cannot be reproduced from a file name.

### Changed

- **The API key is now handled by the shared `secret-value` module of the code-kit library** (same behaviour in the cases you can see: it moves into the keychain on the first start, stays in `data.json` with a console warning if the keychain refuses it). Two small differences: line breaks are stripped from the key (as the keychain does; spaces stay), and clearing the field removes the keychain entry. A keychain that accepts a value but does not keep it is now caught on load as well.
- Kit vendoring raised from `obsidian-kit` 0.57.0 to 0.60.1 and from `code-kit` 0.24.0 to 0.27.1. Nothing changes for users from this step alone: of the modules this plugin vendors, only the version headers differ (the releases in between changed other modules: tool providers, share export, slug, local time stamps, secret values, which this plugin does not use yet).
- **The page description now comes from the frontmatter field `description`, with `summary` as a fallback.** `description` is the field name Wiki.js itself uses, so a vault pulled from an existing wiki keeps its descriptions on the next push instead of losing them. A note with both fields uses `description`; notes that only use `summary` behave as before.
- **Wiki paths: note names are now turned into slugs by the shared slug function of the code-kit library.** Same result as before for `a-z`, digits, umlauts, `ß`, the 18 accented letters the old table listed, and punctuation, which is still removed (`04:35` stays `0435`, `Node.js` stays `nodejs`). **One difference can change a wiki path:** a character that Unicode can decompose into a base letter now keeps that letter instead of being deleted. `Čeština` was `etina` and is now `cestina`, `m²` was `m` and is now `m2`, `ﬁ` was dropped and is now `fi`, and letters such as `ï`, `õ`, `å`, which the old table lacked, are kept as `i`, `o`, `a` instead of vanishing. **A note whose name contains such a character now maps to a different wiki path:** the page at the old path shows as removed locally and the note as new. After updating, check the *Removed locally* rows in the status view, or rename the note back to the old spelling. Nothing is moved or deleted on its own.

## [0.3.2] — 2026-10-12

### Changed

- Kit vendoring raised from `obsidian-kit` 0.45.1 to 0.57.0 and from `code-kit` 0.8.0 to 0.24.0 (`secrets` now comes from `code-kit`). Nothing changes for users: the bundled plugin file is byte-identical before and after; the gate and 253 tests ran green before, 257 after (four of them cover the frontmatter fix below).

### Fixed

- **A pull no longer deletes the frontmatter of the local note.** Pulling a page changed on the wiki replaced the whole file with the wiki text, so `seitentyp`, `aliases`, `tags` and every other frontmatter field were lost. The local frontmatter block now stays untouched and only the text below it follows the wiki; the page is not reported as locally changed afterwards.

## [0.3.1] — 2026-10-03

### Changed

- The author in `manifest.json` is now "Johannes Kaindl"; Obsidian shows it in the plugin list.
- The changelog is now written entirely in English.
- Internal design notes moved out of the repository; the user documentation is unchanged.

## [0.3.0] — 2026-09-30

### Changed

- **The API key now lives in Obsidian's keychain (Secret Storage) instead of in plain text in `data.json`.** An existing key is moved into the keychain on the first start after the update and removed from `data.json`. The keychain is per device: if you sync the vault to a second device, enter the key there once. If the keychain rejects the value, it stays in `data.json` and the console warns instead of silently losing it. **Breaking:** `minAppVersion` rises from 1.8.7 to 1.11.4 (Secret Storage only exists from there); older Obsidian versions stay on 0.2.1.
- Kit vendoring raised from `obsidian-kit` 0.30.0 to 0.45.1 and from `code-kit` 0.5.0 to 0.8.0 (new: module `secrets`); the gate and 243 tests ran green before and after.

### Added

- The GitHub release now also carries a ready-to-unpack `wikijs-maintainer.zip` (the plugin folder with `main.js`, `manifest.json` and `styles.css`) and a `checksums.sha256` file. For a manual install, download the zip and unpack it into `.obsidian/plugins/` instead of creating the folder and saving three files by hand.

## [0.2.1] — 2026-09-26

### Changed
- **The "API key" field in the settings shows dots instead of plain text.** Until now the key was readable in the field — visible in screenshots and screen shares. The row is a `render` hatch with `type="password"`, because Obsidian's declarative settings have no password type; it stays findable through the settings search ("token", "bearer", "api key"). Storage is unchanged in `data.json`; moving to the keychain is not part of this change.

## [0.2.0] — 2026-09-26

### Added
- **Help row at the top of the settings** with links to the documentation and the issue tracker (kit `help-setting`, `obsidian-kit` 0.43.0).

### Fixed
- **An API key with characters outside Latin-1 now aborts with a readable message instead of dying in the header conversion.** Header values are ByteStrings — a key containing, for example, "•" used to make `requestUrl`/`fetch` crash with "Cannot convert argument to a ByteString …". The GraphQL client now checks this before every request.

### Changed
- **`scripts/shots.ts` no longer writes a non-ASCII placeholder into the vault settings for `settings.png`.** Previously `"•".repeat(48)` ended up permanently in the `data.json` of the recording vault — the next GUI smoke run inherited the broken key and aborted on the first GraphQL fetch. The masking for the image now happens in the rendering (`type="password"` only for the recording); the stored value is an ASCII placeholder.
- **The GUI smoke checks the API key for Latin-1 suitability before it goes into a header** — a damaged key in the vault now shows up as a red check point with a tally, not as a bare abort without a result.

## [0.1.3] — 2026-08-18

### Changed
- **README illustrated.** Four images (status view, settings tab, conflict and removal dialogs) in `README.md`/`README.de.md` — until then the README carried only badges. Recording driver and contract in `docs/images/`.
- **`README.de.md` brought up to date with 0.1.2.** The German version had been frozen since the MVP: "Not yet in the Community Store" (it has been since 2026-08-12), and the limits list knew neither "Adopt page" nor "Discard snapshot". Also removed a duplicated "Requirements" section from the English version.
- **The GUI smoke automates the four 0.1.2 dead-end exits** (occupied slug own/foreign, orphaned snapshot, no silent abort for an externally deleted note) — 11/11 instead of 7/7, counter-check verified.
- **The GUI smoke's CDP bridge imports the central umbrella version** (`tools/obsidian-cdp/`) instead of carrying it inline; this also fixes a focus-guard gap (Chromium throttles unfocused windows, which went unnoticed without a check).

## [0.1.2] — 2026-08-14

### Added
- **Exit from "Occupied".** For an occupied slug the status view offers "Adopt page": the plugin fetches the wiki page and records the missing snapshot **only if** its content matches your own version character for character. This covers exactly the path on which this state actually arises (page created, writing the snapshot failed afterwards). If the content differs, it is a foreign page — then nothing is adopted and it says so. The path never writes to the wiki.
- **Exit from "Stale snapshot".** Rows with no local note and no wiki page get "Discard snapshot". The service refuses the deletion as long as either of the two still exists: a snapshot is the basis of every later drift comparison.

### Fixed
- **Three silent aborts in the status view now report themselves.** A slug collision that arose between display and click, a vanished entry and a missing local note led to no push **and** no message.
- **The status view reads the client's error classification.** A rejected API key still appeared there as a bare "Forbidden" — the same finding that was fixed for the commands on 2026-08-12, one door further.
- **Foreign file extensions are cut off instead of being pulled into the slug.** `Not-A-Page.canvas` produced the path `not-a-pagecanvas`; note names with a dot (`Node.js Grundlagen.md`) stay untouched.
- **An incomplete plan entry is no longer reported as a slug collision.** It has its own reason and its own message; the old one sent the user searching for a page that does not exist.
- **The collision hint no longer covers the state label** — the row shows both.

### Changed
- Blocking reasons are now handled exhaustively by type (`assertNever`): a new reason without its own message breaks the build instead of ending up in the last message listed. Exactly this path had produced the bug above.
- 235 tests (previously 225), including the previously untested write adapter that creates files in the vault during a pull.

## [0.1.1] — 2026-08-12

## [0.1.0] — 2026-08-12

### Added
- One-way sync (push/pull) of a vault folder against a Wiki.js 2.x instance via GraphQL, snapshot-based (`src/core/sync-plan.ts` + `snapshot.ts`): vault path ↔ wiki path through deterministic slugification, drift guard immediately before every write (`updatedAt` comparison as a string).
- Four commands: "Show sync status", "Push current note", "Push all changes", "Pull current note from wiki".
- Status view with push/pull buttons per row; warning blocks for slug collisions (blocks the push for the pages concerned) and for ambiguous note names (blocks nothing — `[[Name]]` stays text instead of a link there).
- Conflict dialog with a line diff (local vs. wiki), even if the wiki page was reset to the old state in the meantime. No merge in the MVP — the decision is up to the user (keep local / cancel; "keep wiki" only cancels the push but does **not** bring the wiki version into the vault — a conflict entry cannot be pulled, see limits below).
- Removal dialog when a note is taken out of the sync folder: unpublish (default) / delete / keep; Esc always means keep.
- Bulk push runs sequentially and collects errors instead of stopping at the first failure; the report counts Created/Updated/Blocked/Errors.
- Obsidian Markdown → Wiki.js Markdown: wikilinks → wiki links, callouts → Wiki.js blockquote classes (`is-info`/`is-success`/`is-warning`/`is-danger`).
- GraphQL client over `requestUrl` with timeout and normalised errors (`src/wikijs/client.ts`); schema measured against a running instance instead of derived from the docs (`docs/LAB.md`, tool `npm run lab:wikijs`).
- Full i18n (DE/EN, EN canonical).
- 158 tests, gate green (`lint`, `typecheck`, `typecheck:scripts`, `test`, `check:pure`, `build`).

### Limits (deliberately not in the MVP)
- Images/assets are not synchronised (V2).
- No three-way merge on conflicts (V3) — the snapshot structure is already the basis for it.
- No automatic pull out of a conflict: as long as a page is changed both locally and in the wiki, there is no way to bring the wiki version into the vault with one click — only "New on wiki" and "Changed on wiki" can be pulled. If you want the wiki version, copy it from the diff in the conflict dialog or align the local file by hand until the conflict is resolved.

### Verified

- Tested against a real Wiki.js 2.x instance and a running Obsidian, not just against mocks: `docs/SMOKE.md` (seven points automated through `npm run smoke:gui`, the rest by hand). The first run found three bugs that 194 green unit tests could not see — all fixed before this release.
- The GraphQL schema is measured, not derived from the documentation (`docs/LAB.md`) — including the two places where Wiki.js' runtime behaviour deviates from its own schema declaration (`content` and `tags` are declared optional on `pages.update` but are mandatory).
