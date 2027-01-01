# Wiki.js Maintainer

> 🇬🇧 English · [🇩🇪 Deutsch](https://github.com/johannes-kaindl/wikijs-maintainer/blob/main/README.de.md)

Obsidian plugin that publishes and syncs notes from one folder of your vault to a [Wiki.js](https://js.wiki/) 2.x instance over its GraphQL API.

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](https://github.com/johannes-kaindl/wikijs-maintainer/blob/main/LICENSE) [![Docs: CC BY-SA 4.0](https://img.shields.io/badge/docs-CC%20BY--SA%204.0-lightgrey.svg)](https://github.com/johannes-kaindl/wikijs-maintainer/blob/main/LICENSE-DOCS) [![Release](https://img.shields.io/github/v/release/johannes-kaindl/wikijs-maintainer?label=release)](https://github.com/johannes-kaindl/wikijs-maintainer/releases) ![Platform](https://img.shields.io/badge/platform-Obsidian-lightgrey)

<p align="center"><img src="https://raw.githubusercontent.com/johannes-kaindl/wikijs-maintainer/main/docs/images/overview.png" width="820" alt="The sync status view listing pages as New, Changed locally, Conflict and Occupied, with a slug-collision warning and an ambiguous-note-name hint above the list"></p>

## Features

- **Publish by moving.** Notes in one folder of your vault (default `_published`) become wiki pages; the folder structure maps 1:1 onto wiki paths. Moving a note in there *is* the decision to publish it; nothing is sent until you push.
- **Never overwrites silently.** Before every write the plugin re-checks the page's remote timestamp. If it moved, you get a line diff and decide — the push does not proceed on its own. Before deleting or unpublishing, the dialog tells you that the page was changed in the wiki.
- **Two-way, as far as the MVP goes.** Pages changed or newly created in the wiki can be pulled into the vault.
- **Obsidian markdown is translated on the way out.** Wikilinks become wiki links, callouts become Wiki.js blockquote classes; links to unpublished notes are defused to plain text instead of pointing nowhere, and counted in the sync report.
- **Removing a note asks first**, and defaults to unpublishing (reversible) rather than deleting.
- **Collisions are caught, not resolved behind your back.** Two notes that map onto the same wiki path block each other until you rename one.

## Requirements

- Obsidian 1.16.2 or newer.
- A **Wiki.js 2.x** instance you can reach over HTTPS (plain `http` only after you allow it for that address in the settings).
- An API key from a Wiki.js group with **write access to pages** (Administration → Groups → API Access).

## Install

From Obsidian: **Settings → Community plugins → Browse**, search for "Wiki.js Maintainer". (Listed since 2026-08-12.)

### Manual

1. Copy `main.js`, `manifest.json` and `styles.css` into `<vault>/.obsidian/plugins/wikijs-maintainer/`.
2. Enable **Wiki.js Maintainer** under Settings → Community plugins.

### From source

```bash
npm install
npm run build
# main.js manifest.json styles.css → <vault>/.obsidian/plugins/wikijs-maintainer/
```

Or, with the target folder in the environment: `OBSIDIAN_PLUGIN_DIR=… npm run deploy`. Note that Obsidian keeps the previously loaded `main.js` in memory — after deploying, toggle the plugin off and on (or restart Obsidian) to pick up the new build.

## Configuration

Open the plugin's settings tab and fill in:

- **Wiki URL** — base URL of your Wiki.js instance, without `/graphql` (e.g. `https://wiki.example.org`).
- **API key** — a token from a Wiki.js **group with write access to pages** (Administration → Groups → API Access). A key without page-write rights fails every push with an authentication error, not a silent no-op. The key is kept in Obsidian's secret storage, not in `data.json`. If the secret storage does not take a key that is already in `data.json` (left over from an earlier version), it stays there in plain text; the plugin says so in a notice and next to the field, and entering it again moves it. The key belongs to the server it was entered for: if another device changes **Wiki URL** to another server, the plugin asks for the key of that server and does not use the stored one. Each device keeps and removes its own key.
- **Sync folder** — the vault folder whose notes get published (default `_published`). Its structure maps 1:1 onto wiki paths: `_published/Network/DNS-Setup.md` becomes `network/dns-setup`. Moving a note into this folder is a publication decision.
- **Test connection** — lists the pages of your locale to check URL and API key in one click
- **Snapshot folder** — where the sync snapshots live. Empty (default): the plugin folder, which does not travel with your vault; a vault folder such as `.wikijs-snapshots` lets a second device open the same vault with a clean plan
- **Required frontmatter fields** — comma-separated keys every page must carry before it is pushed (empty by default). A page missing one shows as blocked with the field name in the status view, and *Push all changes* skips it
- **Wiki locale** — the Wiki.js locale of the pages this plugin manages: new pages are created in it, pages of other locales are ignored (default `de`).
- **Request timeout** — per-request timeout in seconds (5–120, default 30).

<img src="https://raw.githubusercontent.com/johannes-kaindl/wikijs-maintainer/main/docs/images/settings.png" width="820" alt="The plugin's settings tab: Wiki URL, API key, sync folder, wiki locale and request timeout">

## Usage

Five commands, all from the command palette:

- **Open sidebar** — opens a view listing every page under the sync root as new, changed, conflicting, removed, or unchanged. Not every row has a button: **Push** appears for "New", "Changed locally" and "Conflict"; **Pull** appears for "Changed on wiki" and "New on wiki". The other states ("Occupied", "Removed locally", "Removed on wiki", "Stale snapshot", "Unchanged") show status only — there is nothing to push or pull, or (for "Removed locally") the action needs the confirmation dialog that only a collect push shows. Slug collisions and ambiguous note names are called out above the list (see below).
- **Push current note** — publishes or updates the active note.
- **Push all changes** — runs the full sync plan. Continues past a failing page instead of stopping the batch; failures are collected and reported in a summary Notice at the end.
- **Import existing wiki pages** — for a wiki that already has pages: creates a note for every wiki page you do not have yet and writes the snapshot, so everything starts as unchanged. A report comes first (how many notes are new, how many existing notes lie on a wiki page); for those you choose *Import new only* or *Wiki wins* (the wiki text replaces the note's text, its frontmatter stays; the report names pages whose properties still differ, and a push asks before it overwrites them). It never writes to the wiki. The new notes carry the page's title, description and tags as frontmatter, and `wiki_published: false` for an unpublished page, so the next push changes nothing by accident. A page whose wiki path a file name cannot reproduce (a `ß`, an umlaut or capital letters) also gets a `wiki_path` line, which pins the path; remove it to let the file name decide again.
- **Pull current note from wiki** — pulls the active note's content from the wiki when it changed remotely. A pull replaces only the text below the frontmatter: the note's frontmatter block (`title`, `tags`, `seitentyp`, `aliases`, …) stays exactly as it is, because the wiki does not hold it. If the page's title, description, tags or visibility differ from the note after that, the message names them, the page stays “Changed on wiki”, and a push asks before it overwrites them. Match the note's frontmatter to settle it.

## Command line

The plugin adds commands to Obsidian's command line interface (it has to be switched on in Obsidian's general settings; the interface exists since Obsidian 1.12.2, and this plugin needs 1.16.2 anyway). They run as `obsidian <command>`, work against the running desktop app and answer in English. For a vault that is not the default one, put `vault=<name>` **in front of** the command (otherwise the answer is `Error: Command … not found`). The exit code of `obsidian` is 0 even when a command fails: an error is a line starting with `Error: `, or, with `format=json`, `"ok": false`.

All of them only read. Pushing, pulling, importing, adopting a page and discarding a snapshot stay in the app.

| Command | Parameters | What it does |
|---|---|---|
| `wikijs-maintainer:status` | | Lists the commands and the settings that decide what they refer to: whether URL and API key are set (never their value), sync folder, locale, request timeout, snapshot folder. Asks no server |
| `wikijs-maintainer:plan` | `include-unchanged`, `limit=<n>` (default 50) | Per page what a push or pull would do, the same plan as the sync status view; collisions and missing required fields are named |
| `wikijs-maintainer:import-preview` | `limit=<n>` (default 50) | The notes the import of existing wiki pages would create, and the notes that already lie on a page |
| `wikijs-maintainer:test-connection` | | Checks URL, API key and reachability and counts the pages of the configured locale |

Every command also takes `format=json`. `plan`, `import-preview` and `test-connection` ask the configured wiki for its page list and send the stored API key with that request. They wait up to 240 seconds and can end with an error; the request to the wiki itself gives up after the **Request timeout** of the settings (5 to 120 seconds).

```text
$ obsidian wikijs-maintainer:plan
5 pages need action for sync folder "Publish", wiki locale "en" (2 create, 1 update, 1 new-remote, 1 occupied); 1 in step. 1 wiki path is claimed by several notes and cannot be pushed.
update: edited <- Publish/Edited.md; note changed, a push would update the page
create: fresh <- Publish/Fresh.md; new note, a push would create the page; a push is blocked, missing fields: title
new-remote: only-wiki; page only in the wiki, a pull would create the note
occupied: taken <- Publish/Taken.md; note and page under one path without a snapshot; a push is blocked, missing fields: title
create: two-words <- Publish/Two Words.md; new note, a push would create the page; a push is blocked, several notes claim this path
collision: two-words <- Publish/two-words.md, Publish/Two Words.md

$ obsidian wikijs-maintainer:import-preview
An import for sync folder "Publish", wiki locale "en" would create 1 note; 1 existing note lies on a wiki page and would be replaced only with "Wiki wins". Run the import in the app.
new note for page only-wiki
note on a page: Publish/Taken.md (page taken)

$ obsidian wikijs-maintainer:test-connection format=json
{"contract":1,"ok":true,"command":"wikijs-maintainer:test-connection","effect":"none","paths":[],"data":{"locale":"en","pages":4}}
```

Without a wiki URL or API key the three commands are refused before any request (answer shortened):

```text
$ obsidian wikijs-maintainer:plan format=json
{"ok":false,"error":{"code":"refused","message":"the wiki URL or the API key is not set","hint":"Set both in the settings of the plugin."}, …}
```

- **No server text, no secrets:** answers never carry the API key or the wiki URL. When the wiki fails, the message is the plugin's own (rejected key, no answer, GraphQL error, HTTP status); the wiki's own wording is shown only in the app.
- **Nothing is written,** neither in the vault nor in the wiki, so `paths` is always empty. If you have just set a **Snapshot folder**, the commands read the snapshots from the plugin folder and leave the one-time copy into the new folder to the app.

## How it works

- **One vault folder maps onto one wiki**, 1:1 by path. There is no multi-instance profile concept.
- **Drift guard.** Immediately before every write, the plugin re-checks the page's remote `updatedAt`. If it moved since the last plan — including if the wiki page was reset back to an older state — a **conflict dialog** opens showing a line diff between the wiki version and your local version. You choose "Keep local" (overwrite), "Keep remote" (abort the push and leave the wiki page untouched — this does **not** pull; see the note under "Limits of this MVP") or "Cancel" (leave the wiki untouched, same effect as "Keep remote").

<img src="https://raw.githubusercontent.com/johannes-kaindl/wikijs-maintainer/main/docs/images/conflict-modal.png" width="820" alt="The conflict dialog: a line diff between the wiki version and the local version, with Keep local, Keep remote and Cancel buttons">

- **Slug collisions.** Two local notes that map to the same wiki path block each other's push entirely; the status view shows the collision and both vault paths until you rename one file.
- **Ambiguous note names.** Two files with the same basename in different folders make `[[Name]]`-style wikilinks ambiguous. This does **not** block publishing — the affected pages still push, but the ambiguous link is left as plain text instead of a wiki link. The status view shows a hint per ambiguous name; fix it by renaming a file or linking by full path.
- **Removing a note from the sync folder** does not delete the wiki page by itself. A collect push asks what to do, defaulting to **unpublish** (reversible; the page's history stays intact). Pressing Esc or closing the dialog always means **keep** — never unpublish or delete by accident.

<img src="https://raw.githubusercontent.com/johannes-kaindl/wikijs-maintainer/main/docs/images/removal-modal.png" width="820" alt="The removal dialog after a collect push: Unpublish, Delete and Keep, with Unpublish highlighted as the recommended action">

- **Markdown conversion is one-way.** Wikilinks become wiki links, callouts become Wiki.js blockquote classes (`{.is-info}` / `.is-success` / `.is-warning` / `.is-danger`). The transformed text is not translated back; the plugin keeps your raw note content and the pushed version as separate snapshots so a later merge can use both.

## Limits of this MVP

- **On a phone or tablet, a redirect can take the API key along.** There Obsidian follows redirects itself and passes the key on, even to another server. Enter the final address of your wiki as **Wiki URL**, one that does not redirect. On desktop the plugin follows redirects itself, leaves the key out when the target is another server, and stops with an error instead of sending what you push there.
- **Update the plugin on all your devices.** Only a device with the current version keeps the API key tied to the server it was entered for. If a device with version 0.6.0 or earlier saved the settings before this device started the new version for the first time, the key field can be empty or hold an older key: enter the API key again.
- **Text from the wiki stays text.** Queries and commands of other plugins (Dataview, Templater and the like) in a page you pull or import are not run. In rare places the plugin adds an invisible character (U+2060) for this; it is never sent back to the wiki.
- **Text only.** Images and other attachments are not synced — they are planned for a later version (asset upload + path rewriting).
- **No merge.** Conflicting changes are never combined automatically; you always resolve them by hand through the conflict dialog. A real three-way merge on top of the existing snapshots is planned for a later version.
- **A renamed note is recognised by name, title or text.** If you rename a note without other changes, its page moves with it. If you also edit the note, or the page changed in the wiki since the last sync, the push asks before it creates a second page. The question names the old page and says whether it was set to unpublished or is gone; in **Push all changes** you can also stop the rest of the run there. These notes count as new, and their page is created and published without a question:
  - a renamed note with a new title and mostly new text; in a short note or a list, a few changed words are enough;
  - a renamed note whose text is mostly the same as in three or more notes, for example a barely filled-in template;
  - a renamed note when a new note already has the old name;
  - a renamed note on a device that has never synced the old page;
  - a renamed note whose old page you unpublished or deleted in the removal dialog with version 0.8.0 or earlier;
  - a copy next to the original, or a section moved into a note of its own.

  If the text should stay hidden, set `wiki_published: false` in the note before you push.
- **No automatic pull out of a conflict.** As long as a page is both changed locally and changed on the wiki, the plugin gives you no button that fetches the wiki version into your vault — a conflicting entry is not pull-able (only "new on wiki" and "changed on wiki" states are). "Keep remote" in the conflict dialog only stops the push; it does not write anything. If you want the wiki's version, copy it out of the diff shown in the conflict dialog, or edit your local note by hand until it matches — once it does, the entry stops being a conflict.
- **Removed on wiki.** If a page is deleted directly in the wiki (e.g. via the Wiki.js admin) while its note still exists locally, the status view shows "Removed on wiki" and no push is offered for it. Recreating a deleted page from the local note isn't supported yet — that's planned for a later version. The snapshot for that page also isn't cleaned up on its own (see "Stale snapshots" below); nothing in the vault is affected.
- **Occupied is only resolved when the page is provably yours.** A page shows as "Occupied" when a local note and a wiki page map onto the same wiki path without a snapshot tying them together. The status view offers **Adopt page**, which fetches the wiki page and — *only* if its content matches your note character for character — writes the missing snapshot, after which the page syncs normally. That covers the way this state actually arises: the page was created successfully and writing the snapshot failed right after. If the content differs, the page is a different page and nothing is adopted; you are told so, and the fix stays manual (rename the local note, or remove the page in the wiki). Adopting never writes to the wiki.
- **Stale snapshots are discarded on request, not automatically.** If both the local note and the wiki page a snapshot pointed at are gone, the status view offers **Discard snapshot** for that row. Nothing is discarded on its own — a snapshot is the basis of every later drift check, so removing one is always your call.

## Documentation

Start at the [documentation index](https://github.com/johannes-kaindl/wikijs-maintainer/blob/main/docs/README.md):

- **[Getting started](https://github.com/johannes-kaindl/wikijs-maintainer/blob/main/docs/getting-started.md)** — from the install to your first published page.
- **[Troubleshooting](https://github.com/johannes-kaindl/wikijs-maintainer/blob/main/docs/troubleshooting.md)** — the message you see, what it means, what to do.

For maintainers and contributors:

- [`docs/SMOKE.md`](https://github.com/johannes-kaindl/wikijs-maintainer/blob/main/docs/SMOKE.md) — the checklist this plugin is verified against, eleven points of it automated (`npm run smoke:gui`)
- [`docs/LAB.md`](https://github.com/johannes-kaindl/wikijs-maintainer/blob/main/docs/LAB.md) — the GraphQL schema **as measured against a running instance**, including the two places where it deviates from what the schema declares
- [`AGENTS.md`](https://github.com/johannes-kaindl/wikijs-maintainer/blob/main/AGENTS.md) — architecture and the decisions behind it
- [`CONTRIBUTING.md`](https://github.com/johannes-kaindl/wikijs-maintainer/blob/main/CONTRIBUTING.md) · [`SECURITY.md`](https://github.com/johannes-kaindl/wikijs-maintainer/blob/main/SECURITY.md) · [`CHANGELOG.md`](https://github.com/johannes-kaindl/wikijs-maintainer/blob/main/CHANGELOG.md)

## License

Code: **AGPL-3.0-or-later** ([`LICENSE`](https://github.com/johannes-kaindl/wikijs-maintainer/blob/main/LICENSE)) — dual-licensing available, see [`LICENSING.md`](https://github.com/johannes-kaindl/wikijs-maintainer/blob/main/LICENSING.md). Documentation and text: **CC BY-SA 4.0** ([`LICENSE-DOCS`](https://github.com/johannes-kaindl/wikijs-maintainer/blob/main/LICENSE-DOCS)).
