---
plugin: wikijs-maintainer
bereich: how-to
summary: "Each entry starts with what you see — the wording is the plugin's own English text — then the cause and what to do."
---

# Troubleshooting

Each entry starts with what you see — the wording is the plugin's own English text — then the cause and what to do. If yours is not here, see [Getting help](#getting-help).

## Nothing happens on push

> Set the wiki URL and API key first.

**Fix:** fill in **Wiki URL** and **API key** under **Settings → Wiki.js Maintainer**.

> This note is outside the sync folder (_published).

**Cause:** **Push current note** and **Pull current note from wiki** only act on notes below the **Sync folder**.

**Fix:** move the note into that folder, or change **Sync folder**.

## The wiki rejected the API key

> The wiki rejected the API key. Check it in the plugin settings — a key needs write access to pages.

**Cause:** the key is wrong, disabled, or belongs to a group without write access to pages.

**Fix:** in Wiki.js open **Administration → Groups**, check the group's page permissions and that **API Access** is enabled, then create a new key and paste it into **API key**.

## Another device changed the wiki address

> Another device changed the wiki address to …. The API key stored on this device is not used for it; enter the one that belongs to it in the settings.

**Cause:** the synced settings name another server than the one the API key on this device was entered for.

**Fix:** if the new address is right, enter the API key of that server under **API key**. It replaces the former one on this device. If the address is wrong, set **Wiki URL** back; the stored key applies again.

## The API key field only shows dots

The **API key** field masks its content on purpose, so the key is not readable in screenshots or during screen sharing. You cannot reveal it in the settings.

**Fix:** to check which key is stored, create a new key in Wiki.js (**Administration → API Access**) and paste it into the field; the old one stays valid until you revoke it there. Since 0.3.0 the key is kept in Obsidian's keychain (Secret Storage), not in the plugin's `data.json`, so it no longer travels with the vault through sync. The keychain is per device: after syncing the vault to another device, enter the key there once. A key from an older version is moved into the keychain automatically on the first start.

## The wiki could not be reached

> The wiki could not be reached: …

**Cause:** the address is wrong, the server is down, or the request timed out. The text after the colon is the underlying reason. `redirect to another origin refused` means that the address redirects to another server: the plugin does not send your data there.

**Fix:** check **Wiki URL** — the final address, base only, no `/graphql`. If the wiki is slow, raise **Request timeout** (5 to 120 seconds, default 30).

## A page is blocked

> Blocked: … changed on the wiki since the last plan — no push.

**Cause:** the page was edited in the wiki between the status view and your push. The plugin never overwrites silently.

**Fix:** refresh the status view and push again. If the local note also changed, a conflict dialog shows a line diff and offers **Keep local** (overwrite the wiki), **Keep remote** (stop, leave the wiki page untouched) and **Cancel**. **Keep remote** does not pull; to take the wiki's text, copy it from the diff or edit your note until it matches.

> Blocked: … already exists on the wiki under another page.

**Cause:** the row reads **Occupied**. A wiki page exists at the path this note maps to, but the plugin holds no snapshot tying the two together.

**Fix:** press **Adopt page**. If the wiki page matches your note character for character, the plugin starts tracking it. If it differs, you are told: *Not adopted: the wiki page at … holds different content, so it isn't this note. Rename the note or remove the page in the wiki.*

> Blocked: … is claimed by more than one local file.

**Cause:** two notes map onto the same wiki path, for example `Dns Setup.md` and `dns-setup.md`. The row reads **Blocked: slug collision**.

**Fix:** rename one of the two files.

> Blocked: … was deleted on the wiki. Recreating a deleted page isn't supported yet.

**Cause:** the row reads **Removed on wiki**.

**Fix:** recreate the page in the wiki by hand, or remove the local note from the sync folder.

> Blocked: … has no local note to push (removed, wiki-only, or an orphaned snapshot).

**Cause:** the row has nothing to push.

**Fix:** use **Pull** for a wiki-only page.

> Blocked: … is no longer in the plan — the view was out of date. It has been refreshed.

**Fix:** try again; the view has been refreshed.

## A link stays plain text

The sync status view shows *Ambiguous note name: …* with the hint *[[…]] stays plain text — rename one file or link by path.*

**Cause:** two files with the same name in different folders make `[[Name]]` ambiguous. Publishing is not blocked, but that link is not turned into a wiki link.

**Fix:** rename one file or link by full path. The sync report also counts *Unresolved links* to notes that are not published, and *Skipped embeds*: images and other attachments are not synced yet.

## A removed note asks what to do

**Cause:** you removed a note from the sync folder. The dialog **Removed locally** asks what should happen to the page on the wiki.

**Fix:** choose **Unpublish** (reversible, the page history stays), **Delete**, or **Keep**. Closing the dialog with Esc means **Keep**.

## Snapshots

> network/dns-setup still has a local note or a wiki page — its snapshot is still needed.

**Cause:** you pressed **Discard snapshot** on a row where the note or the page still exists. Only a **Stale snapshot** row — note and page both gone — can be discarded.

## The change to a note was not saved

> The change to “…” was not saved.

**Cause:** the note could not be written to disk, for example because the disk is full or another program holds the file. The page does not count as synced.

**Fix:** check the note, free the file and run **Pull current note from wiki** again.

## Wiki.js Maintainer does not start

> Wiki.js Maintainer has not started, because its settings file cannot be read (…).

**Cause:** the plugin's `data.json` is damaged, only half synced or held by another program. Until it can be read, the commands, the sync status view and the settings tab are missing. The file stays as it is. If you closed the notice, **Wiki.js Maintainer: Check settings file** in the command palette shows it again.

**Fix:** if a sync is still running or another program is using the file, let it finish. Otherwise restore the file from a backup or from the version history of Obsidian Sync. Wiki.js Maintainer then starts by itself.

If there is no good version, press **Start over with default settings** in the notice. Enter the server address, the API key and the folder for your pages again. Your notes stay. Your synced devices get the new settings too. The damaged file stays in the plugin folder as `data-unreadable-….json`. It can contain an API key, so delete it when you no longer need it.

> Wiki.js Maintainer: The damaged settings file could not be renamed, so nothing was changed (…).

**Fix:** check whether the file is write-protected or in use by another program, then run **Wiki.js Maintainer: Check settings file** and try again.

## Getting help

Open an issue at [github.com/johannes-kaindl/wikijs-maintainer/issues](https://github.com/johannes-kaindl/wikijs-maintainer/issues). Include the exact message, the Obsidian version and your Wiki.js version. Never paste your API key.
