// vendored from obsidian-kit@0.178.0, src/apps/wikijs-maintainer/obsidian/cli.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Die Befehle des Plugins am Obsidian-CLI (Vertrag: code-kit `cli-contract`, Anmeldung: obsidian-kit `cli-actions`). Alle angemeldeten Aktionen lesen nur; der schreibende
 *  `push` (eine Seite je Aufruf, mit `overwrite`) ist gebaut, aber nicht angemeldet (`wikijsPushAction`). Der Plan
 *  kommt aus demselben `SyncService.buildPlan` wie in der Status-Ansicht (hier ohne jeden Schreibzugriff), die Importvorschau aus demselben
 *  `previewImport` wie im Befehl, die Verbindungsprobe aus demselben `probeConnection` wie im Knopf, `push` aus demselben `planPush`/`writePush` wie der Befehl. Die Texte
 *  sind Englisch und laufen nicht über die Sprachtexte des Plugins; Meldungen des Wikis oder des Netzwerk-Stacks gehen nie hinaus (`cliSealed`, `wikiFailure`). */
import type { Plugin } from "obsidian";
import { cliTargetNote, registerCliActions, type CliAction, type CliCall, type CliRegistration } from "../../../kit-obsidian/cli-actions";
import { realClock } from "../../../kit-obsidian/clock";
import { CliActionError, cliCount, cliLimit, cliSealed, cliStateText, cliWithDeadline, type CliOutcome, type CliParamSpec } from "../../../kit/cli-contract";
import type { SyncEntry, SyncState } from "../core/sync-plan";
import { effectiveWikiPath } from "../core/paths";
import { WikiError } from "../../../kit-obsidian/wikijs-client";
import type { WikijsController } from "./controller";
import type { BuiltPlan, PushOutcome, PushWrite, SyncService } from "./sync-service";


const DEFAULT_LIMIT = 50;
const LIMIT = cliLimit("entries per list", { fallback: DEFAULT_LIMIT });
const INCLUDE_UNCHANGED: CliParamSpec = { name: "include-unchanged", description: "Also list the pages that are in step." };

/** Als `Record` über die Union: ein neuer Zustand bricht den Typecheck, statt in der Zählung zu fehlen. Die Reihenfolge ist die der Zusammenfassung. */
const STATE_TEXT: Record<SyncState, string> = {
  create: "new note, a push would create the page",
  update: "note changed, a push would update the page",
  moved: "note moved, a push would move the page",
  conflict: "both sides changed, needs a decision in the app",
  "remote-changed": "page changed in the wiki, a pull would update the note",
  "new-remote": "page only in the wiki, a pull would create the note",
  occupied: "note and page under one path without a snapshot",
  "removed-locally": "note gone, the app asks what to do with the page",
  "remote-deleted": "page gone in the wiki",
  "stale-snapshot": "snapshot without note and page",
  unchanged: "in step",
};
const STATES = Object.keys(STATE_TEXT) as SyncState[];


function requireConfigured(host: WikijsController): void {
  if (host.hasCredentials()) return;
  throw new CliActionError("refused", "the wiki URL or the API key is not set", "Set both in the settings of the plugin.");
}

const OWN_HINT = "The app shows the full message: press Test in the settings of the plugin.";

/** Ein Fehler des Wikis in eigenen Worten. Sein Text bleibt draußen: er könnte den Schlüssel, eine Adresse mit Zugangsdaten oder Notiztext
 *  wiederholen. Nur der HTTP-Status geht mit. Jeden anderen fremden Fehler ersetzt `cliSealed` als Ganzes. */
function wikiFailure(err: unknown, timeoutSec: number): CliActionError | undefined {
  if (!(err instanceof WikiError)) return undefined;
  if (err.kind === "auth") return new CliActionError("failed", "the wiki rejected the API key", "Check the key and its permissions in the wiki.");
  if (err.kind === "timeout" && "uncertainWrite" in err) return new CliActionError("failed", `no answer from the wiki within ${timeoutSec} s while writing; the page may already have been changed`, "Check the sync status in the app before you push again.");
  if (err.kind === "timeout") return new CliActionError("failed", `no answer from the wiki within ${timeoutSec} s`, "Check that the wiki is running; the request timeout is in the settings.");
  if (err.kind === "invalid") return new CliActionError("failed", "the stored API key holds characters that cannot be sent", "Paste the key again in the settings of the plugin.");
  if (err.kind === "graphql") return new CliActionError("failed", "the wiki answered with a GraphQL error", OWN_HINT);
  const status = /^HTTP \d{3}$/.exec(err.message)?.[0];
  return new CliActionError("failed", `the wiki could not be reached or did not answer as GraphQL${status === undefined ? "" : ` (${status})`}`, "Check the wiki URL in the settings and that the wiki is running.");
}

/** Konfiguriert, mit Frist und mit Fehlern in eigenen Worten: der Rahmen jeder Aktion, die das Wiki fragt. */
async function askWiki<T>(host: WikijsController, work: () => Promise<T>): Promise<T> {
  requireConfigured(host);
  const timeoutSec = host.settings.timeoutSec;
  return cliSealed(async () => {
    return cliWithDeadline(() => work(), { what: "asking the wiki", timers: realClock, hint: "Open the sync status view in the app." });
  }, "the answer of the wiki or a file of the vault could not be processed", OWN_HINT, { onForeign: (err) => wikiFailure(err, timeoutSec) });
}

/** Der Plan der Status-Ansicht, ohne jeden Schreibzugriff, samt dem Dienst, der ihn gebaut hat. */
function readPlan(host: WikijsController): Promise<{ service: SyncService; plan: BuiltPlan }> {
  return askWiki(host, async () => {
    const service = host.buildService();
    return { service, plan: await service.buildPlan({ readOnly: true }) };
  });
}

/** Worauf sich eine Antwort bezieht: Sync-Ordner und Sprache aus den Einstellungen. */
const scopeOf = (host: WikijsController): { sync_folder: string; locale: string } => ({ sync_folder: host.settings.syncRoot, locale: host.settings.locale });
const scopeText = (host: WikijsController): string => `sync folder "${host.settings.syncRoot}", wiki locale "${host.settings.locale}"`;

interface PlanItem {
  wiki_path: string;
  state: SyncState;
  vault_path?: string;
  moved_from?: string;
  /** Mehrere Notizen beanspruchen den Wiki-Pfad: ein Push blockt, gleich was der Zustand sagt. */
  collision?: true;
  /** Seiten ohne Notiz, von denen die neue Notiz stammen kann: ein Push fragt in der App, bevor er eine Seite anlegt. */
  former_pages?: string[];
  /** Pflichtfelder, ohne die ein Push blockt. */
  missing_fields?: string[];
}

function itemOf(entry: SyncEntry, plan: BuiltPlan): PlanItem {
  const missing = entry.local === undefined || entry.state === "unchanged" ? [] : (plan.meta.get(entry.wikiPath)?.missing ?? []);
  return {
    wiki_path: entry.wikiPath,
    state: entry.state,
    ...(entry.local === undefined ? {} : { vault_path: entry.local.vaultPath }),
    ...(entry.movedFrom === undefined ? {} : { moved_from: entry.movedFrom }),
    ...(plan.collisions.some((c) => c.wikiPath === entry.wikiPath) ? { collision: true as const } : {}),
    ...(entry.formerPages === undefined ? {} : { former_pages: entry.formerPages.map((page) => page.wikiPath) }),
    ...(missing.length === 0 ? {} : { missing_fields: missing }),
  };
}

function itemLine(i: PlanItem): string {
  const note = i.vault_path === undefined ? "" : ` <- ${i.vault_path}`;
  const from = i.moved_from === undefined ? "" : ` (was ${i.moved_from})`;
  const claimed = i.collision === undefined ? "" : "; a push is blocked, several notes claim this path";
  const missing = i.missing_fields === undefined ? "" : `; a push is blocked, missing fields: ${i.missing_fields.join(", ")}`;
  const what = i.former_pages === undefined ? STATE_TEXT[i.state] : `new note, may come from a page that has lost its note (${i.former_pages.join(", ")}), a push asks in the app before it creates a page`;
  return `${i.state}: ${i.wiki_path}${from}${note}; ${what}${claimed}${missing}`;
}

const more = (total: number, shown: number, limit: number, what: string): string[] => (total > shown ? [`${total - shown} more ${what} not shown (limit=${limit})`] : []);

async function planAction(host: WikijsController, call: CliCall): Promise<CliOutcome> {
  const limit = LIMIT.read(call.values);
  const all = call.flags["include-unchanged"] === true;
  const { plan } = await readPlan(host);
  const counts = Object.fromEntries(STATES.map((s) => [s, plan.entries.filter((e) => e.state === s).length])) as Record<SyncState, number>;
  const total = plan.entries.length;
  const open = total - counts.unchanged;
  const listed = plan.entries.filter((e) => all || e.state !== "unchanged");
  const items = listed.slice(0, limit).map((e) => itemOf(e, plan));
  const collisions = plan.collisions.slice(0, limit).map((c) => ({ wiki_path: c.wikiPath, vault_paths: c.vaultPaths }));
  const ambiguous = plan.ambiguousNames.slice(0, limit).map((a) => ({ name: a.name, vault_paths: a.vaultPaths }));
  const parts = STATES.filter((s) => s !== "unchanged" && counts[s] > 0).map((s) => `${counts[s]} ${s}`).join(", ");
  const collided = plan.collisions.length === 0 ? "" : ` ${cliCount(plan.collisions.length, "wiki path is", "wiki paths are")} claimed by several notes and cannot be pushed.`;
  const summary = open === 0
    ? `Nothing to do for ${scopeText(host)}: ${cliCount(total, "page")} in step.${collided}`
    : `${cliCount(open, "page needs", "pages need")} action for ${scopeText(host)} (${parts}); ${counts.unchanged} in step.${collided}`;
  return {
    summary,
    effect: "none",
    details: [
      ...items.map(itemLine),
      ...more(listed.length, items.length, limit, "pages"),
      ...collisions.map((c) => `collision: ${c.wiki_path} <- ${c.vault_paths.join(", ")}`),
      ...more(plan.collisions.length, collisions.length, limit, "collisions"),
      ...ambiguous.map((a) => `ambiguous name, wikilinks to it stay text: ${a.name} (${a.vault_paths.join(", ")})`),
      ...more(plan.ambiguousNames.length, ambiguous.length, limit, "ambiguous names"),
    ],
    data: {
      ...scopeOf(host), total, open, counts, items,
      collisions, ambiguous_names: ambiguous,
      truncated: listed.length > items.length || plan.collisions.length > collisions.length || plan.ambiguousNames.length > ambiguous.length,
    },
  };
}

async function importPreview(host: WikijsController, call: CliCall): Promise<CliOutcome> {
  const limit = LIMIT.read(call.values);
  const { service, plan } = await readPlan(host);
  const preview = service.previewImport(plan);
  const noteOf = new Map(plan.entries.map((e) => [e.wikiPath, e.local?.vaultPath]));
  const create = preview.create.slice(0, limit);
  const overwrite = preview.overwrite.slice(0, limit).map((p) => ({ wiki_path: p, vault_path: noteOf.get(p) ?? "" }));
  const nothing = preview.create.length === 0 && preview.overwrite.length === 0;
  const summary = nothing
    ? `Nothing to import for ${scopeText(host)}.`
    : `An import for ${scopeText(host)} would create ${cliCount(preview.create.length, "note")}; ${cliCount(preview.overwrite.length, "existing note lies", "existing notes lie")} on a wiki page and would be replaced only with "Wiki wins". Run the import in the app.`;
  return {
    summary,
    effect: "none",
    details: [
      ...create.map((p) => `new note for page ${p}`),
      ...more(preview.create.length, create.length, limit, "new notes"),
      ...overwrite.map((o) => `note on a page: ${o.vault_path} (page ${o.wiki_path})`),
      ...more(preview.overwrite.length, overwrite.length, limit, "existing notes"),
    ],
    data: {
      ...scopeOf(host), total_create: preview.create.length, total_overwrite: preview.overwrite.length, create, overwrite,
      truncated: preview.create.length > create.length || preview.overwrite.length > overwrite.length,
    },
  };
}

type Blocked = Extract<PushOutcome, { kind: "blocked" }>;

const BLOCKED_TEXT: Record<Blocked["reason"], string> = {
  drift: "the page changed in the wiki since the last sync",
  occupied: "a note and a page lie under one path without a snapshot",
  collision: "several notes claim this wiki path",
  "no-local": "there is no note for this page",
  "remote-deleted": "the page is gone in the wiki",
  incomplete: "the plan entry is incomplete",
  "missing-fields": "required fields are missing in the note",
  "former-page": "the note may come from a page that has lost its note",
};

const needsApp = (): CliActionError => new CliActionError("needs-review", "the page changed in the wiki or both sides changed", "Push it in the app, where the difference is shown.");

function blocked(outcome: Blocked): CliActionError {
  if (outcome.reason === "drift") return needsApp();
  const fields = outcome.reason === "missing-fields" ? `: ${outcome.fields.join(", ")}` : "";
  return new CliActionError("refused", `${BLOCKED_TEXT[outcome.reason]}${fields}`, "The sync status view in the app shows the details.");
}

const WOULD: Record<PushWrite["op"], string> = { create: "create the page", update: "update the page", move: "move the page" };
const DID: Record<PushWrite["op"], string> = { create: "Created the page", update: "Updated the page", move: "Moved the page" };

/** Eine Seite schieben: derselbe Plan- und Schreibschritt wie der Befehl in der App. `write: false` (Vorschau) schreibt nichts. Die CLI fragt nie:
 *  Konflikt und Drift bleiben in der Oberfläche. */
async function push(host: WikijsController, call: CliCall, write: boolean): Promise<CliOutcome> {
  const note = cliTargetNote(call);
  // Läuft die CLI-Frist ab, ist die Antwort schon draußen: danach wird nichts mehr geschrieben.
  const answered = new AbortController();
  const work = async (): Promise<CliOutcome> => {
    const service = host.buildService();
    const wikiPath = effectiveWikiPath(note.path, host.settings.syncRoot, await call.app.vault.cachedRead(note));
    if (wikiPath === null) throw new CliActionError("refused", `the note is outside the sync folder "${host.settings.syncRoot}"`, "Name a note inside the sync folder.");
    const plan = await service.buildPlan({ readOnly: !write });
    const entry = plan.entries.find((e) => e.wikiPath === wikiPath);
    const meta = plan.meta.get(wikiPath);
    if (entry === undefined || meta === undefined) throw new CliActionError("refused", "the note is not a synced page", "The sync status view in the app lists the synced pages.");
    const step = await service.planPush(entry, meta, plan.collisions);
    const data = { ...scopeOf(host), wiki_path: wikiPath, vault_path: note.path };
    if (step.kind === "choose") throw needsApp();
    if (step.kind === "confirm-create") throw new CliActionError("needs-review", `the note may come from a page that has lost its note: ${step.former.map((page) => page.wikiPath).join(", ")}`, "Push it in the app, which asks before it creates a page.");
    if (step.kind === "done") {
      if (step.outcome.kind === "blocked") throw blocked(step.outcome);
      return { summary: `Nothing to push: ${wikiPath} is in step.`, effect: "unchanged", data };
    }
    const op = step.write.op;
    if (write) {
      if (answered.signal.aborted) throw new CliActionError("failed", "the time limit of the command passed before the write", "Run it again.");
      const outcome = await service.writePush(entry, meta, step.write);
      if (outcome.kind === "blocked") throw blocked(outcome);
    }
    return {
      summary: write ? `${DID[op]} ${wikiPath} from ${note.path}.` : `A push of ${note.path} would ${WOULD[op]} ${wikiPath}.`,
      effect: op === "create" ? "created" : "changed",
      paths: [host.snapshotPath(wikiPath)],
      data: { ...data, operation: op },
    };
  };
  try {
    return await askWiki(host, work);
  } finally {
    answered.abort();
  }
}

async function testConnection(host: WikijsController): Promise<CliOutcome> {
  const pages = await askWiki(host, () => host.probeConnection());
  return { summary: `Connected: ${cliCount(pages, "page")} in wiki locale "${host.settings.locale}".`, effect: "none", data: { locale: host.settings.locale, pages } };
}

const ASKS = "Asks the wiki for its page list and sends the stored API key to the configured wiki; writes nothing, neither in the vault nor in the wiki. Waits up to 240 s.";

export function wikijsCliActions(host: WikijsController): CliAction[] {
  return [
    {
      name: "plan",
      description: `Compare the notes in the sync folder of the settings with the pages of the wiki and list per page what a push or pull would do. ${ASKS}`,
      writes: false,
      params: [INCLUDE_UNCHANGED, LIMIT.param],
      run: (call) => planAction(host, call),
    },
    {
      name: "import-preview",
      description: `List what the import of existing wiki pages into the sync folder would create and which notes already lie on a page. The import itself stays in the app. ${ASKS}`,
      writes: false,
      params: [LIMIT.param],
      run: (call) => importPreview(host, call),
    },
    {
      name: "test-connection",
      description: `Check URL, API key and reachability of the wiki and count its pages in the configured locale. ${ASKS}`,
      writes: false,
      run: () => testConnection(host),
    },
  ];
}

/** `push` am CLI: gebaut und gegen den Stub getestet, aber NICHT angemeldet. Am echten CLI ist er nie gemessen (Welle 50), und er schreibt ins Wiki. Wieder
 *  einschalten: hinten an die Liste von `wikijsCliActions` setzen, README und CHANGELOG des Plugins ergänzen, dann die Punkte 19 bis 22 des GUI-Smokes fahren. */
export function wikijsPushAction(host: WikijsController): CliAction {
  return {
    name: "push",
    description: "Push one note of the sync folder to the wiki: create, update or move its page and save the snapshot of the synced state. Sends the stored API key to the configured wiki. Without overwrite (or with dry-run) it only says what it would do. A page that changed in the wiki, or a conflict, stays in the app (needs-review). Waits up to 240 s.",
    writes: true,
    dryRun: true,
    confirm: "overwrite",
    scope: ["path", "file"],
    writesTo: { description: "the page in the wiki, and the snapshot file of that page in the snapshot folder of the settings", state: "snapshot_folder" },
    preview: (call) => push(host, call, false),
    run: (call) => push(host, call, true),
  };
}

/** Was der Statusbefehl zeigt: ob URL und Schlüssel gesetzt sind (nie ihr Wert), wohin und in welcher Sprache abgeglichen wird. Kein Netzaufruf. */
export function wikijsCliState(host: WikijsController): Record<string, unknown> {
  const s = host.settings;
  return {
    url_set: s.baseUrl.trim() !== "",
    api_key_set: s.apiKey.trim() !== "",
    sync_folder: cliStateText(s.syncRoot),
    locale: cliStateText(s.locale),
    request_timeout_seconds: s.timeoutSec,
    snapshot_folder: cliStateText(s.snapshotFolder) || "(plugin folder)",
  };
}

export function registerWikijsCli(plugin: Plugin, host: WikijsController): CliRegistration {
  return registerCliActions(plugin, wikijsCliActions(host), { state: () => wikijsCliState(host) });
}
