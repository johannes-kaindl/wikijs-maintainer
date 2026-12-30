// vendored from obsidian-kit@0.172.0, src/apps/wikijs-maintainer/core/page-meta.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Frontmatter → Wiki.js-Seitenmetadaten. Das Frontmatter selbst wird NIE gepusht
// (Spec § 3): es ist Vault-Verwaltung, in der Wiki-Seite waere es sichtbarer Muell.
// Ausgewertet werden nur title, description (Rueckfall summary), tags und wiki_published.
import { parseFrontmatter, type FmValue } from "../../../kit/frontmatter";
import { unquietValue } from "../../../kit/quiet-marks";
import { splitList } from "../../../kit/split-list";

export interface PageMeta {
  title: string;
  description: string;
  tags: string[];
  /** Frontmatter `wiki_published`; ohne Angabe `true` (das Verhalten vor diesem Feld). */
  published: boolean;
  /** Konfigurierte Pflichtfelder, die in dieser Notiz fehlen oder leer sind. */
  missing: string[];
  body: string;
}

function asString(value: FmValue | undefined): string {
  if (value === undefined) return "";
  return Array.isArray(value) ? value.join(", ") : String(value);
}

function asTags(value: FmValue | undefined): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return splitList(String(value));
  return value.map((tag) => tag.trim()).filter((tag) => tag !== "");
}

function isBlank(value: FmValue | undefined): boolean {
  if (value === undefined) return true;
  return Array.isArray(value) ? value.length === 0 : String(value).trim() === "";
}

const PUBLISHED_TRUE = new Set(["true", "yes", "on", "1"]);

/** Sichtbarkeit der Wiki-Seite. Fehlt das Feld oder ist es leer, gilt `true`. Ein Wert, der
 *  weder als Ja noch als Nein lesbar ist, gilt als `false`: eine Seite mit privaten Daten
 *  soll an einem Tippfehler unsichtbar bleiben, nicht online gehen. */
function asPublished(value: FmValue | undefined): boolean {
  if (value === undefined) return true;
  const text = Array.isArray(value) ? value.join(",") : String(value);
  const normalized = text.trim().toLowerCase();
  if (normalized === "") return true;
  return PUBLISHED_TRUE.has(normalized);
}

/** `fallbackTitle` ist der Dateiname ohne Endung — der Titel der Wiki-Seite, wenn
 *  kein Frontmatter-`title` gesetzt ist (Spec § 3). */
export function extractPageMeta(raw: string, fallbackTitle: string, requiredFields: string[] = []): PageMeta {
  const parsed = parseFrontmatter(raw);
  // Das unsichtbare Zeichen aus dem Pull (`pure/quiet-marks`) bleibt im Vault: Ins Wiki und in jeden Vergleich gehen die Werte ohne es.
  parsed.data = unquietValue(parsed.data) as typeof parsed.data;
  const title = asString(parsed.data.title).trim();
  // `description` heisst das Feld in Wiki.js und in jedem daraus gezogenen Vault; `summary` bleibt Rueckfall.
  const description = asString(parsed.data.description).trim();
  return {
    title: title === "" ? fallbackTitle : title,
    description: description === "" ? asString(parsed.data.summary).trim() : description,
    tags: asTags(parsed.data.tags),
    published: asPublished(parsed.data.wiki_published),
    missing: requiredFields.filter((field) => isBlank(parsed.data[field])),
    // parseFrontmatter konsumiert nur den Zeilenumbruch direkt hinter dem
    // schliessenden "---" — die im Vault uebliche Leerzeile zwischen
    // Frontmatter und Text bleibt im Body stehen. Getrimmt, sonst begaenne
    // praktisch jede gepushte Wiki-Seite mit einer Leerzeile (und bekaeme sie
    // beim Pull zurueck in den Vault).
    body: unquietValue(parsed.body.replace(/^\n+/, "")),
  };
}
