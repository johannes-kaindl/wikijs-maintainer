# Wiki.js Maintainer

> [🇬🇧 English](https://github.com/johannes-kaindl/wikijs-maintainer/blob/main/README.md) · 🇩🇪 Deutsch

Obsidian-Plugin, das Notizen aus **einem** Ordner deines Vaults über die GraphQL-API in eine [Wiki.js](https://js.wiki/)-2.x-Instanz veröffentlicht und mit ihr abgleicht.

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](https://github.com/johannes-kaindl/wikijs-maintainer/blob/main/LICENSE) [![Docs: CC BY-SA 4.0](https://img.shields.io/badge/docs-CC%20BY--SA%204.0-lightgrey.svg)](https://github.com/johannes-kaindl/wikijs-maintainer/blob/main/LICENSE-DOCS) [![Release](https://img.shields.io/github/v/release/johannes-kaindl/wikijs-maintainer?label=release)](https://github.com/johannes-kaindl/wikijs-maintainer/releases) ![Platform](https://img.shields.io/badge/platform-Obsidian-lightgrey)

<p align="center"><img src="https://raw.githubusercontent.com/johannes-kaindl/wikijs-maintainer/main/docs/images/overview.png" width="820" alt="Die Sync-Status-Ansicht mit Zeilen in den Zuständen Neu, Lokal geändert, Konflikt und Belegt, darüber eine Slug-Kollisionswarnung und ein Hinweis auf einen mehrdeutigen Notiznamen"></p>

## Features

- **Veröffentlichen durch Verschieben.** Notizen in einem Ordner deines Vaults (Standard `_published`) werden zu Wiki-Seiten; die Ordnerstruktur bildet 1:1 den Wiki-Pfad. Eine Notiz dorthin zu ziehen *ist* die Entscheidung, sie zu veröffentlichen.
- **Überschreibt nie stillschweigend.** Unmittelbar vor jedem Schreiben prüft das Plugin den Änderungszeitstempel der Wiki-Seite. Hat er sich bewegt, bekommst du einen Zeilen-Diff und entscheidest — der Push läuft nicht von selbst weiter.
- **Zwei Richtungen, soweit der MVP reicht.** Seiten, die im Wiki geändert oder neu angelegt wurden, lassen sich in den Vault ziehen.
- **Obsidian-Markdown wird beim Push übersetzt.** Wikilinks werden zu Wiki-Links, Callouts zu Wiki.js-Blockquote-Klassen; Links auf nicht veröffentlichte Notizen werden zu reinem Text entschärft, statt ins Leere zu zeigen, und im Bericht gezählt.
- **Eine Notiz zu entfernen fragt nach** — und schlägt Depublizieren vor (umkehrbar) statt Löschen.
- **Kollisionen werden gemeldet, nicht hinter deinem Rücken aufgelöst.** Zwei Notizen, die auf denselben Wiki-Pfad fallen, sperren sich gegenseitig, bis du eine umbenennst.

## Voraussetzungen

- Obsidian 1.16.2 oder neuer.
- Eine **Wiki.js-2.x**-Instanz, die über HTTPS erreichbar ist (unverschlüsseltes `http` nur, wenn du es in den Einstellungen für diese Adresse erlaubst).
- Einen API-Schlüssel aus einer Wiki.js-Gruppe mit **Schreibrecht auf Seiten** (Administration → Gruppen → API-Zugriff).

## Installation

In Obsidian: **Einstellungen → Community-Plugins → Durchsuchen**, nach „Wiki.js Maintainer" suchen. (Gelistet seit 2026-08-12.)

### Von Hand

1. `main.js`, `manifest.json` und `styles.css` nach `<vault>/.obsidian/plugins/wikijs-maintainer/` kopieren.
2. **Wiki.js Maintainer** unter Einstellungen → Community-Plugins aktivieren.

### Aus dem Quellcode

```bash
npm install
npm run build
# main.js manifest.json styles.css → <vault>/.obsidian/plugins/wikijs-maintainer/
```

Obsidian hält den zuvor geladenen `main.js` im Speicher — nach dem Kopieren das Plugin aus- und wieder einschalten (oder Obsidian neu starten).

## Konfiguration

Im Einstellungs-Tab des Plugins eintragen:

- **Wiki-URL** — Basis-URL deiner Instanz, ohne `/graphql`.
- **API-Schlüssel** — Token einer Gruppe mit Schreibrecht auf Seiten. Ein Schlüssel ohne dieses Recht lässt jeden Push mit einer Authentifizierungsmeldung scheitern, nicht still ins Leere laufen. Er liegt im Schlüsselbund von Obsidian, nicht in `data.json`. Nimmt der Schlüsselbund einen Schlüssel nicht an, der schon in `data.json` steht (aus einer früheren Fassung), bleibt er dort im Klartext; das Plugin sagt es in einem Hinweis und am Feld, und neu eingegeben wandert er. Der Schlüssel gehört zu dem Server, für den er eingegeben wurde: Ändert ein anderes Gerät die **Wiki-URL** auf einen anderen Server, fragt das Plugin nach dem Schlüssel für diesen Server und benutzt den gespeicherten nicht. Jedes Gerät führt und entfernt seinen eigenen Schlüssel.
- **Sync-Ordner** — der Vault-Ordner, dessen Notizen veröffentlicht werden (Standard `_published`). `_published/Netzwerk/DNS-Setup.md` wird zu `netzwerk/dns-setup`.
- **Verbindung testen** — listet die Seiten deiner Sprache und prüft so URL und API-Schlüssel mit einem Klick
- **Snapshot-Ordner** — wo die Sync-Snapshots liegen. Leer (Standard): der Plugin-Ordner, der nicht mit dem Vault reist; ein Vault-Ordner wie `.wikijs-snapshots` lässt ein zweites Gerät den Vault mit sauberem Plan öffnen
- **Pflicht-Frontmatter** — kommagetrennte Schlüssel, die jede Seite vor dem Push tragen muss (Standard: leer). Fehlt eines, erscheint die Seite in der Status-Ansicht als blockiert mit dem Feldnamen, und *Alle Änderungen pushen* überspringt sie
- **Wiki-Sprache** — Locale der Seiten, die das Plugin verwaltet (Standard `de`): neue Seiten entstehen in ihr, Seiten anderer Sprachen werden ignoriert. Sie muss in deiner Instanz **installiert** sein, sonst lehnt Wiki.js das Anlegen ab.
- **Zeitlimit** — Sekunden pro Anfrage (5–120, Standard 30).

<img src="https://raw.githubusercontent.com/johannes-kaindl/wikijs-maintainer/main/docs/images/settings.png" width="820" alt="Der Einstellungs-Tab des Plugins: Wiki-URL, API-Schlüssel, Sync-Ordner, Wiki-Sprache und Zeitlimit">

## Verwendung

Fünf Befehle, alle über die Befehlspalette:

- **Seitenleiste öffnen** — listet jede Seite unter der Sync-Wurzel als neu, geändert, konfliktär, entfernt oder unverändert. Nicht jede Zeile hat einen Knopf: **Push** bei „Neu", „Lokal geändert" und „Konflikt"; **Pull** bei „Im Wiki geändert" und „Neu im Wiki". Die übrigen Zustände („Belegt", „Lokal entfernt", „Im Wiki entfernt", „Veralteter Snapshot", „Unverändert") zeigen nur den Status — es gibt nichts zu pushen oder zu pullen, oder (bei „Lokal entfernt") die Aktion braucht den Bestätigungsdialog, den nur ein Sammel-Push zeigt. Kollisionen und mehrdeutige Notiznamen stehen über der Liste (siehe unten).
- **Aktuelle Notiz pushen** — veröffentlicht oder aktualisiert die aktive Notiz.
- **Alle Änderungen pushen** — fährt den vollen Plan. Eine fehlgeschlagene Seite beendet den Lauf nicht; die Fehler stehen mit Ursache in der Abschlussmeldung.
- **Bestehende Wiki-Seiten übernehmen** — für ein Wiki, das schon Seiten hat: legt zu jeder Wiki-Seite, die du noch nicht hast, eine Notiz an und schreibt den Snapshot, sodass alles als unverändert startet. Zuerst kommt ein Bericht (wie viele Notizen neu sind, wie viele vorhandene Notizen auf einer Wiki-Seite liegen); für diese wählst du *Nur neue übernehmen* oder *Wiki gewinnt* (der Wiki-Text ersetzt den Text der Notiz, ihr Frontmatter bleibt; der Bericht nennt Seiten, deren Eigenschaften noch abweichen, und ein Push fragt, bevor er sie überschreibt). Es schreibt nie ins Wiki. Die neuen Notizen tragen Titel, Beschreibung und Tags der Seite als Frontmatter, bei einer unveröffentlichten Seite zusätzlich `wiki_published: false`, damit der nächste Push nichts versehentlich ändert. Eine Seite, deren Wiki-Pfad ein Dateiname nicht abbilden kann (`ß`, Umlaut oder Großbuchstaben), bekommt zusätzlich eine Zeile `wiki_path`, die den Pfad festhält; entferne sie, damit wieder der Dateiname entscheidet.
- **Aktuelle Notiz vom Wiki pullen** — zieht den Wiki-Stand in den Vault, wenn die Seite dort geändert wurde. Ein Pull ersetzt nur den Text unter dem Frontmatter: der Frontmatter-Block der Notiz (`title`, `tags`, `seitentyp`, `aliases`, …) bleibt unverändert, weil das Wiki ihn nicht kennt. Weichen Titel, Beschreibung, Tags oder Sichtbarkeit der Seite danach von der Notiz ab, nennt die Meldung sie, die Seite bleibt „Im Wiki geändert“, und ein Push fragt, bevor er sie überschreibt. Gleiche das Frontmatter der Notiz an, dann ist der Punkt erledigt.

## Kommandozeile

Das Plugin ergänzt die Kommandozeile von Obsidian um eigene Befehle (sie muss in den allgemeinen Einstellungen von Obsidian eingeschaltet sein; es gibt sie ab Obsidian 1.12.2, und dieses Plugin braucht ohnehin 1.16.2). Sie laufen als `obsidian <befehl>`, arbeiten gegen die laufende Desktop-App und antworten auf Englisch. Für einen Vault, der nicht der Standard-Vault ist, gehört `vault=<Name>` **vor** den Befehl (sonst lautet die Antwort `Error: Command … not found`). Der Exit-Code von `obsidian` ist auch bei einem Fehler 0: Ein Fehler ist eine Zeile, die mit `Error: ` beginnt, oder mit `format=json` ein `"ok": false`.

Alle Befehle lesen nur. Pushen, Pullen, Importieren, eine Seite übernehmen und einen Snapshot verwerfen bleiben in der App.

| Befehl | Parameter | Was er tut |
|---|---|---|
| `wikijs-maintainer:status` | | Nennt die Befehle und die Einstellungen, auf die sie sich beziehen: ob URL und API-Schlüssel gesetzt sind (nie ihr Wert), Sync-Ordner, Sprache, Zeitlimit je Anfrage, Snapshot-Ordner. Fragt keinen Server |
| `wikijs-maintainer:plan` | `include-unchanged`, `limit=<n>` (Standard 50) | Je Seite, was ein Push oder Pull täte, derselbe Plan wie in der Status-Ansicht; Kollisionen und fehlende Pflichtfelder werden genannt |
| `wikijs-maintainer:import-preview` | `limit=<n>` (Standard 50) | Welche Notizen die Übernahme bestehender Wiki-Seiten anlegen würde und welche Notizen schon auf einer Seite liegen |
| `wikijs-maintainer:test-connection` | | Prüft URL, API-Schlüssel und Erreichbarkeit und zählt die Seiten der eingestellten Sprache |

Jeder Befehl kennt außerdem `format=json`. `plan`, `import-preview` und `test-connection` fragen beim eingestellten Wiki die Seitenliste ab und senden dabei den gespeicherten API-Schlüssel. Sie warten bis zu 240 Sekunden und können mit einem Fehler enden; die Anfrage an das Wiki selbst gibt nach dem **Zeitlimit je Anfrage** der Einstellungen auf (5 bis 120 Sekunden).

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

Ohne Wiki-URL oder API-Schlüssel werden die drei Befehle vor jeder Anfrage abgelehnt (Antwort gekürzt):

```text
$ obsidian wikijs-maintainer:plan format=json
{"ok":false,"error":{"code":"refused","message":"the wiki URL or the API key is not set","hint":"Set both in the settings of the plugin."}, …}
```

- **Kein Servertext, keine Geheimnisse:** Antworten tragen nie den API-Schlüssel oder die Wiki-URL. Scheitert das Wiki, ist die Meldung die eigene des Plugins (Schlüssel abgelehnt, keine Antwort, GraphQL-Fehler, HTTP-Status); den Wortlaut des Wikis zeigt nur die App.
- **Geschrieben wird nichts,** weder im Vault noch im Wiki; `paths` ist deshalb immer leer. Ist gerade erst ein **Snapshot-Ordner** gesetzt worden, lesen die Befehle die Snapshots aus dem Plugin-Ordner und überlassen das einmalige Kopieren in den neuen Ordner der App.

## Funktionsweise

- **Ein Vault-Ordner gehört zu einem Wiki**, 1:1 über den Pfad. Kein Profil-Konzept.
- **Vor dem Löschen und Depublizieren** sagt der Dialog, ob die Seite seit dem letzten Abgleich im Wiki geändert wurde; ändert sie sich, während der Dialog offen ist, wird nichts geschrieben.
- **Drift-Guard.** Vor jedem Schreiben wird der Zeitstempel der Wiki-Seite neu geholt. Weicht er ab — auch wenn die Seite zwischenzeitlich auf einen älteren Stand zurückgesetzt wurde — öffnet sich der **Konflikt-Dialog** mit einem Zeilen-Diff. Du wählst „Lokal behalten" (überschreiben), „Wiki behalten" (Push abbrechen, das Wiki bleibt unberührt — es wird dabei **nichts** geholt) oder „Abbrechen".

<img src="https://raw.githubusercontent.com/johannes-kaindl/wikijs-maintainer/main/docs/images/conflict-modal.png" width="820" alt="Der Konflikt-Dialog: ein Zeilen-Diff zwischen Wiki- und lokaler Fassung, mit den Knöpfen Lokal behalten, Wiki behalten und Abbrechen">

- **Slug-Kollisionen** sperren den Push für beide beteiligten Notizen, bis eine umbenannt ist.
- **Mehrdeutige Notiznamen** sperren nichts: die Seiten werden gepusht, nur bleibt `[[Name]]` in ihnen reiner Text statt eines Links. Die Status-Ansicht weist darauf hin.
- **Eine Notiz aus dem Sync-Ordner zu ziehen** löscht die Wiki-Seite nicht von selbst. Der Sammel-Push fragt und schlägt **Depublizieren** vor; Esc bedeutet immer „behalten" — nie depublizieren oder löschen.

<img src="https://raw.githubusercontent.com/johannes-kaindl/wikijs-maintainer/main/docs/images/removal-modal.png" width="820" alt="Der Entfernen-Dialog nach einem Sammel-Push: Depublizieren, Löschen und Behalten, mit Depublizieren als hervorgehobener empfohlener Aktion">

- **Die Markdown-Umwandlung ist einweg.** Das Plugin bewahrt deshalb den Rohtext und die gepushte Fassung als getrennte Snapshots, damit ein späterer Merge beide hat.

## Grenzen dieses MVP

- **Am Handy und Tablet kann eine Weiterleitung den API-Schlüssel mitnehmen.** Dort folgt Obsidian Weiterleitungen selbst und gibt den Schlüssel weiter, auch an einen anderen Server. Trag deshalb als **Wiki-URL** die endgültige Adresse deines Wikis ein, die nicht weiterleitet. Am Desktop folgt das Plugin Weiterleitungen selbst, lässt den Schlüssel weg, wenn das Ziel ein anderer Server ist, und bricht mit einem Fehler ab, statt dorthin zu schicken, was du pushst.
- **Aktualisiere das Plugin auf allen Geräten.** Nur ein Gerät mit der aktuellen Fassung hält den API-Schlüssel an dem Server fest, für den er eingegeben wurde. Hat ein Gerät mit Version 0.6.0 oder älter die Einstellungen gespeichert, bevor dieses Gerät die neue Fassung zum ersten Mal gestartet hat, kann das Schlüsselfeld leer sein oder einen älteren Schlüssel halten: Trag den API-Schlüssel neu ein.
- **Text aus dem Wiki bleibt Text.** Abfragen und Befehle anderer Plugins (Dataview, Templater und ähnliche) in einer geholten oder importierten Seite werden nicht ausgeführt. An seltenen Stellen setzt das Plugin dafür ein unsichtbares Zeichen (U+2060); ins Wiki geht es nie zurück.
- **Nur Text.** Bilder und Anhänge werden nicht mitgesynct — für eine spätere Version geplant (Asset-Upload + Pfad-Umschreibung).
- **Kein Merge.** Widersprüchliche Änderungen werden nie automatisch zusammengeführt; du löst sie immer von Hand über den Konflikt-Dialog. Ein echter Drei-Wege-Merge auf Basis der vorhandenen Snapshots ist für eine spätere Version geplant.
- **Eine umbenannte Notiz wird an Name, Titel oder Text erkannt.** Benennst du eine Notiz ohne weitere Änderung um, zieht ihre Seite mit. Bearbeitest du sie zugleich oder hat sich die Seite seit dem letzten Abgleich im Wiki geändert, fragt der Push, bevor er eine zweite Seite anlegt. Die Frage nennt die alte Seite und sagt, ob sie auf nicht veröffentlicht gestellt oder nicht mehr da ist; bei **Alle Änderungen pushen** kannst du dort auch den Rest des Laufs anhalten. Diese Notizen gelten als neu, ihre Seite wird ohne Frage angelegt und veröffentlicht:
  - eine umbenannte Notiz mit neuem Titel und überwiegend neuem Text; bei einer kurzen Notiz oder einer Liste reichen wenige geänderte Wörter;
  - eine umbenannte Notiz, deren Text überwiegend auch in drei oder mehr Notizen steht, etwa eine kaum ausgefüllte Vorlage;
  - eine umbenannte Notiz, wenn eine neue Notiz schon den alten Namen trägt;
  - eine umbenannte Notiz auf einem Gerät, das die alte Seite nie abgeglichen hat;
  - eine umbenannte Notiz, deren alte Seite du mit Version 0.8.0 oder älter im Entfernen-Dialog depubliziert oder gelöscht hast;
  - eine Kopie neben dem Original oder ein Abschnitt, den du in eine eigene Notiz ausgelagert hast.

  Soll der Text verborgen bleiben, setz vor dem Push `wiki_published: false` in der Notiz.
- **Kein automatischer Weg aus einem Konflikt heraus.** Solange eine Seite sowohl lokal als auch im Wiki geändert ist, gibt es keinen Knopf, der die Wiki-Fassung in den Vault holt — ein Konflikt-Eintrag ist nicht pull-fähig (nur „Neu im Wiki" und „Im Wiki geändert" sind es). „Wiki behalten" im Konflikt-Dialog bricht nur den Push ab; es schreibt nichts. Wer den Wiki-Text will, kopiert ihn aus dem Diff im Dialog oder gleicht die lokale Notiz von Hand an — sobald sie übereinstimmt, ist es kein Konflikt mehr.
- **Im Wiki entfernt.** Wird eine Seite direkt im Wiki gelöscht (z. B. über die Wiki.js-Administration), während die Notiz lokal noch existiert, zeigt die Status-Ansicht „Im Wiki entfernt" und bietet keinen Push dafür an. Eine gelöschte Seite aus der lokalen Notiz neu anzulegen wird noch nicht unterstützt — für eine spätere Version geplant. Auch der Snapshot dieser Seite räumt sich nicht von selbst auf (siehe „Veralteter Snapshot" unten); am Vault ändert das nichts.
- **„Belegt" löst sich nur auf, wenn die Seite nachweislich deine ist.** Eine Seite zeigt „Belegt", wenn eine lokale Notiz und eine Wiki-Seite auf denselben Wiki-Pfad fallen, ohne dass ein Snapshot beide verbindet. Die Status-Ansicht bietet **Seite übernehmen** an: das holt die Wiki-Seite und schreibt — *nur* wenn ihr Inhalt Zeichen für Zeichen mit deiner Notiz übereinstimmt — den fehlenden Snapshot, danach synct die Seite normal weiter. Das deckt den Weg ab, auf dem dieser Zustand tatsächlich entsteht: das Anlegen der Seite gelang, das Schreiben des Snapshots danach schlug fehl. Weicht der Inhalt ab, ist es eine andere Seite und nichts wird übernommen; das wird gemeldet, und die Korrektur bleibt manuell (Notiz umbenennen oder die Seite im Wiki entfernen). Übernehmen schreibt nie ins Wiki.
- **Veraltete Snapshots werden auf Wunsch verworfen, nicht automatisch.** Existieren weder die lokale Notiz noch die Wiki-Seite, auf die ein Snapshot zeigte, bietet die Status-Ansicht für diese Zeile **Snapshot verwerfen** an. Verworfen wird nichts von selbst — ein Snapshot ist die Grundlage jedes späteren Drift-Checks, ihn zu entfernen bleibt deine Entscheidung.

## Dokumentation

Einstieg ist der [Doku-Index](https://github.com/johannes-kaindl/wikijs-maintainer/blob/main/docs/README.md) (englisch):

- **[Getting started](https://github.com/johannes-kaindl/wikijs-maintainer/blob/main/docs/getting-started.md)** — von der Installation bis zur ersten veröffentlichten Seite.
- **[Troubleshooting](https://github.com/johannes-kaindl/wikijs-maintainer/blob/main/docs/troubleshooting.md)** — die Meldung, ihre Ursache und die Abhilfe.

Für Maintainer und Mitwirkende:

- [`docs/SMOKE.md`](https://github.com/johannes-kaindl/wikijs-maintainer/blob/main/docs/SMOKE.md) — die Prüfliste, gegen die das Plugin verifiziert ist; elf Punkte davon automatisiert (`npm run smoke:gui`)
- [`docs/LAB.md`](https://github.com/johannes-kaindl/wikijs-maintainer/blob/main/docs/LAB.md) — das GraphQL-Schema, **gegen eine laufende Instanz gemessen**, samt der zwei Stellen, an denen das Verhalten von der Deklaration abweicht
- [`AGENTS.md`](https://github.com/johannes-kaindl/wikijs-maintainer/blob/main/AGENTS.md) — Architektur und die Entscheidungen dahinter
- [`CONTRIBUTING.md`](https://github.com/johannes-kaindl/wikijs-maintainer/blob/main/CONTRIBUTING.md) · [`SECURITY.md`](https://github.com/johannes-kaindl/wikijs-maintainer/blob/main/SECURITY.md) · [`CHANGELOG.md`](https://github.com/johannes-kaindl/wikijs-maintainer/blob/main/CHANGELOG.md)

## Lizenz

Code: **AGPL-3.0-or-later** ([`LICENSE`](https://github.com/johannes-kaindl/wikijs-maintainer/blob/main/LICENSE)) — Dual-Lizenzierung möglich, siehe [`LICENSING.md`](https://github.com/johannes-kaindl/wikijs-maintainer/blob/main/LICENSING.md). Dokumentation und Text: **CC BY-SA 4.0** ([`LICENSE-DOCS`](https://github.com/johannes-kaindl/wikijs-maintainer/blob/main/LICENSE-DOCS)).
