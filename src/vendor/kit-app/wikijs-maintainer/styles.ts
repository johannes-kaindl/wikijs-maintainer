// vendored from obsidian-kit@0.132.0, src/apps/wikijs-maintainer/styles.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Styles der App Wiki.js Maintainer; das Plugin trägt sie als `styles.css` (Kopie dieser Konstante, Store-Artefakt). Nur Theme-Variablen (UI-STANDARD). */
export const WIKIJS_MAINTAINER_CSS = `/* Wiki.js Maintainer — nur Theme-CSS-Variablen, keine festen Farben (UI-STANDARD.md). */

.wikijs-diff {
  max-height: 50vh;
  overflow: auto;
  font-family: var(--font-monospace);
  font-size: var(--font-smaller);
}
.wikijs-diff-line { white-space: pre-wrap; padding: 0 var(--size-2-2); }
.wikijs-diff-add { background-color: var(--background-modifier-success); }
.wikijs-diff-del { background-color: var(--background-modifier-error); }

.wikijs-collision {
  border-left: 3px solid var(--text-error);
  padding: var(--size-2-2) var(--size-4-2);
  margin-bottom: var(--size-4-2);
}
/* Hinweis, kein Fehler -- deshalb die Warn-Farbe, nicht die Fehler-Farbe. */
.wikijs-ambiguous {
  border-left: 3px solid var(--text-warning);
  padding: var(--size-2-2) var(--size-4-2);
  margin-bottom: var(--size-4-2);
}

/* Status-Indikator (UI-STANDARD § 8): Form (Icon) UND Farbe UND Klasse UND aria-label. */
.wikijs-status { display: inline-flex; align-items: center; margin-right: var(--size-4-2); }
.wikijs-status.is-ok { color: var(--text-success); }
.wikijs-status.is-warning { color: var(--text-warning); }
.wikijs-status.is-error { color: var(--text-error); }

/* Fehlerzustand der Ansicht: kein Sackgassen-Text, sondern Meldung + Knopf darunter. */
.wikijs-error { display: flex; align-items: center; gap: var(--size-4-1); padding: var(--size-4-2) 0; }

/* Leerzustand (UI-STANDARD § 8): kurzer Text, der sagt, was als Naechstes zu tun ist. */
.wikijs-empty { color: var(--text-muted); font-size: var(--font-ui-small); }
`;
