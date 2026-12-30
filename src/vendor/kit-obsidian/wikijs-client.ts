// vendored from obsidian-kit@0.172.0, src/obsidian/wikijs-client.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/**
 * wikijs-client — GraphQL-Client für Wiki.js 2.x über `requestUrl` (Seiten listen, lesen, anlegen, ändern, verschieben, depublizieren, löschen).
 * `requestUrl` kennt weder Timeout noch Abbruch, deshalb läuft jeder Aufruf durch `requestWithTimeout` (Frist, Fehler als Wert, auch ein
 * synchroner Wurf, Token in Meldungen geschwärzt). Fehler kommen als `WikiError` mit `kind`; die eigenen Fehlertexte sind englisch und über
 * `messages` ersetzbar. Der Schlüssel wird nie protokolliert. Aus der App `wikijs-maintainer`.
 */
import { requestWithTimeout } from "./request";
import { mayCarryCredentials } from "../kit/loopback";
import {
  CREATE_PAGE, DELETE_PAGE, LIST_PAGES, MOVE_PAGE, PAGE_UPDATED_AT, SINGLE_PAGE, UNPUBLISH_PAGE, UPDATE_PAGE,
  type WikiRemotePage,
} from "../kit/wikijs-api";

export interface WikiClientOptions {
  baseUrl: string;
  token: string;
  locale: string;
  timeoutMs: number;
  /** Der Nutzer erlaubt, den Schlüssel an genau diese Instanz auch über unverschlüsseltes http zu schicken. Nur das Literal `true` zählt;
   *  ohne Freigabe geht er nur über https oder an den eigenen Rechner (`mayCarryCredentials`), sonst geht keine Anfrage hinaus. */
  allowInsecureHttp?: boolean;
  /** Ersetzt einzelne der englischen Fehlertexte (Sprache des Trägers). */
  messages?: Partial<WikiClientMessages>;
}

/** Die Texte, die der Client selbst erzeugt (Server-Meldungen werden durchgereicht). */
export interface WikiClientMessages {
  invalidToken: string;
  /** Der Schlüssel wurde nicht über unverschlüsseltes http geschickt (Host als `host:port`). */
  insecureHttp: (host: string) => string;
  badAddress: string;
  timeout: (ms: number) => string;
  noData: string;
  unknownReason: string;
  failed: (action: WikiAction, reason: string) => string;
  noPage: (action: "create" | "update") => string;
  notFound: (id: number) => string;
}

export type WikiAction = "create" | "update" | "unpublish" | "move" | "delete";

const ACTION: Record<WikiAction, string> = { create: "Create", update: "Update", unpublish: "Unpublish", move: "Move", delete: "Delete" };

export const WIKI_CLIENT_MESSAGES: WikiClientMessages = {
  badAddress: "The address of the wiki cannot be read. Check it in the settings; nothing was sent.",
  invalidToken: "The API key contains characters outside Latin-1; header values are byte strings.",
  insecureHttp: (host) => `The API key was not sent to ${host} because the address is unencrypted (http). If this is a server in your own network, allow it in the settings.`,
  timeout: (ms) => `No answer within ${ms} ms`,
  noData: "Answer without data",
  unknownReason: "unknown reason",
  failed: (action, reason) => `${ACTION[action]} failed: ${reason}`,
  noPage: (action) => `${ACTION[action]} reported success without a page`,
  notFound: (id) => `Page ${id} not found`,
};

export interface PageInput {
  path: string;
  title: string;
  description: string;
  tags: string[];
  content: string;
  /** Sichtbarkeit nach dem Push; kommt aus der Notiz, nicht aus dem Werkzeug. */
  published: boolean;
}

export interface FetchedPage {
  id: number;
  path: string;
  title: string;
  description: string;
  content: string;
  updatedAt: string;
  /** Sichtbarkeit im Wiki; fehlt sie in einer Antwort, gilt die Seite als veroeffentlicht. */
  isPublished?: boolean;
  /** Flach gezogen aus der `tags { tag }`-Form der API. Leere Liste statt
   *  `undefined`, weil der update-Resolver darueber stolpert (s. `UNPUBLISH_PAGE` in `pure/wikijs-api`). */
  tags: string[];
}

/** Fehler mit Ursache statt nur Text: die UI unterscheidet "Server sagt nein"
 *  (Meldung zeigen) von "Server schweigt" (Wiederholen anbieten). */
export class WikiError extends Error {
  constructor(
    readonly kind: "network" | "timeout" | "auth" | "graphql" | "invalid",
    message: string,
  ) {
    super(message);
    this.name = "WikiError";
  }
}

/** Header-Werte sind ByteStrings (Latin-1) — ein Schluessel mit z.B. "•" (U+2022)
 *  liesse requestUrl/fetch erst BEIM SENDEN mit einem kryptischen "Cannot convert
 *  argument to a ByteString"-Fehler sterben (gemessen 2026-09-16 im GUI-Smoke:
 *  ein Fixture/Aufnahme-Schritt hatte genau so einen Schluessel im Vault
 *  hinterlassen). Die Pruefung VOR dem Request macht daraus einen lesbaren
 *  Abbruch statt eines Absturzes in der Konvertierung. Codepunkt-Schleife statt
 *  Regex: `no-control-regex` weist einen U+0000-U+00FF-Bereich als Kontrollzeichen-Literal ab. */
function hasNonLatin1(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    if ((s.codePointAt(i) ?? 0) > 255) return true;
  }
  return false;
}

/** Unterfelder von ResponseStatus sind laut Messung NICHT gemessen — nur eine
 *  begruendete Annahme (`succeeded errorCode slug message`). `assertSucceeded`
 *  unten prueft deshalb strikt auf `=== true`: fehlt das Feld oder heisst es
 *  anders, faellt der Erfolgspfad auf "fehlgeschlagen" statt auf einen falschen
 *  Erfolg. */
/** Erkennt die Berechtigungs-Absagen von Wiki.js im GraphQL-Kanal. Bewusst eng
 *  gehalten: ein zu weiter Ausdruck stufte fachliche Fehler faelschlich als
 *  Schluesselproblem ein und schickte den Nutzer auf die falsche Faehrte. */
const AUTH_MESSAGE = /\bforbidden\b|\bunauthorized\b|not authorized|invalid token|jwt/i;

interface ResponseResult {
  succeeded: boolean;
  errorCode?: number;
  slug?: string;
  message?: string;
}

export class WikiClient {
  private readonly messages: WikiClientMessages;

  constructor(private readonly opts: WikiClientOptions) {
    this.messages = { ...WIKI_CLIENT_MESSAGES, ...opts.messages };
  }

  private get endpoint(): string {
    return `${this.opts.baseUrl.replace(/\/+$/, "")}/graphql`;
  }

  private async gql<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
    // Die eine Stelle, durch die jede Anfrage geht: hier endet ein Schlüssel, der sonst im Klartext ins Netz ginge. Ohne Anfrage, ohne Schlüssel im Text.
    // Zuerst die Lesbarkeit: eine unlesbare Adresse kann ein Passwort tragen und steht deshalb nie in der Meldung.
    if (!URL.canParse(this.endpoint)) throw new WikiError("invalid", this.messages.badAddress);
    if (!mayCarryCredentials(this.endpoint, this.opts.allowInsecureHttp === true)) {
      throw new WikiError("invalid", this.messages.insecureHttp(new URL(this.endpoint).host));
    }
    if (hasNonLatin1(this.opts.token)) {
      throw new WikiError("invalid", this.messages.invalidToken);
    }
    const res = await requestWithTimeout(
      {
        url: this.endpoint,
        method: "POST",
        contentType: "application/json",
        headers: { Authorization: `Bearer ${this.opts.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ query, variables }),
      },
      { timeoutMs: this.opts.timeoutMs },
    );
    if (!res.ok) {
      if (res.kind === "timeout") throw new WikiError("timeout", this.messages.timeout(this.opts.timeoutMs));
      if (res.status === 401 || res.status === 403) throw new WikiError("auth", res.message);
      throw new WikiError("network", res.message);
    }

    // Bei dieser Instanz (hinter Caddy) ist eine HTML-Fehlerseite bei 200 (Proxy schluckt
    // einen 502 vom neustartenden Container) der Normalfall einer Stoerung, nicht die
    // Ausnahme. `json()` des Kits wirft nie. kind="network", nicht "graphql": die Antwort
    // ist gar keine GraphQL-Antwort (kein gueltiges JSON), sondern ein Transportweg-Problem
    // vor der GraphQL-Ebene.
    const body = res.json();
    if (!body.ok) throw new WikiError("network", body.message);
    const payload = body.value as { data?: T; errors?: { message: string }[] };
    if (payload.errors && payload.errors.length > 0) {
      const raw = payload.errors.map((e) => e.message).join("; ");
      const message = this.hideToken(raw);
      // Wiki.js meldet fehlende Berechtigung NICHT ueber den HTTP-Status, sondern mit
      // HTTP 200 und einem GraphQL-Fehler (gemessen 2026-08-12: "Forbidden" beim
      // Schreiben, "You are not authorized to view this page" beim Lesen). Ohne diese
      // Einordnung stuende in der Oberflaeche "Forbidden" — ein Wort, das dem Nutzer
      // nicht sagt, dass sein Schluessel das Problem ist.
      throw new WikiError(AUTH_MESSAGE.test(message) ? "auth" : "graphql", message);
    }
    if (payload.data === undefined) throw new WikiError("graphql", this.messages.noData);
    return payload.data;
  }

  /** Wiki.js meldet fachliche Fehler mit HTTP 200 im responseResult — unbehandelt
   *  sieht ein fehlgeschlagener Push wie ein gelungener aus. */
  private assertSucceeded(result: ResponseResult | undefined, what: WikiAction): void {
    if (result?.succeeded === true) return;
    throw new WikiError("graphql", this.messages.failed(what, this.hideToken(result?.message ?? this.messages.unknownReason)));
  }

  /** Ein Server, der den Schlüssel in seine Meldung spiegelt, darf ihn nicht in Oberfläche oder Protokoll tragen. */
  private hideToken(text: string): string {
    return this.opts.token === "" ? text : text.split(this.opts.token).join("***");
  }

  async listPages(): Promise<WikiRemotePage[]> {
    const data = await this.gql<{ pages: { list: WikiRemotePage[] } }>(LIST_PAGES);
    // Pfad allein identifiziert in Wiki.js keine Seite; ein Wiki kann `home` in mehreren Sprachen
    // fuehren. Das Plugin verwaltet genau eine (Einstellung `locale`).
    return data.pages.list.filter((p) => p.locale === undefined || p.locale === this.opts.locale);
  }

  /** `pages.single` ist `null`, wenn die Seite (z.B. im Wiki-Admin) geloescht wurde —
   *  ein ganz normaler GraphQL-Erfolg, kein Transportfehler. Ungeschuetzt dereferenziert
   *  bricht das die Zusage "Fehler sind normalisiert" mit einem rohen TypeError; deshalb
   *  hier auf `WikiError("graphql", …)` abgebildet statt eine fuenfte `kind` zu erfinden. */
  async fetchPage(id: number): Promise<FetchedPage> {
    type RawPage = Omit<FetchedPage, "tags"> & { tags: { tag: string }[] | null };
    const data = await this.gql<{ pages: { single: RawPage | null } }>(SINGLE_PAGE, { id });
    const page = data.pages.single;
    if (page === null) throw new WikiError("graphql", this.messages.notFound(id));
    // Die API liefert Tags als Objektliste; nach aussen ist die flache Form die
    // brauchbare — und `null` wird zur leeren Liste, weil der update-Resolver
    // ueber ein fehlendes `tags` stolpert (s. UNPUBLISH_PAGE).
    return { ...page, tags: (page.tags ?? []).map((t) => t.tag) };
  }

  async fetchUpdatedAt(id: number): Promise<string> {
    const data = await this.gql<{ pages: { single: { updatedAt: string } | null } }>(PAGE_UPDATED_AT, { id });
    if (data.pages.single === null) throw new WikiError("graphql", this.messages.notFound(id));
    return data.pages.single.updatedAt;
  }

  async createPage(input: PageInput): Promise<{ id: number; updatedAt: string }> {
    const data = await this.gql<{
      pages: { create: { responseResult: ResponseResult; page: { id: number; updatedAt: string } | null } };
    }>(CREATE_PAGE, { ...input, isPublished: input.published, locale: this.opts.locale });
    this.assertSucceeded(data.pages.create.responseResult, "create");
    const page = data.pages.create.page;
    if (page === null) throw new WikiError("graphql", this.messages.noPage("create"));
    return { id: page.id, updatedAt: page.updatedAt };
  }

  async updatePage(id: number, input: PageInput): Promise<{ updatedAt: string }> {
    const data = await this.gql<{
      pages: { update: { responseResult: ResponseResult; page: { updatedAt: string } | null } };
    }>(UPDATE_PAGE, { id, ...input, isPublished: input.published });
    this.assertSucceeded(data.pages.update.responseResult, "update");
    const page = data.pages.update.page;
    if (page === null) throw new WikiError("graphql", this.messages.noPage("update"));
    return { updatedAt: page.updatedAt };
  }

  /** Zweistufig, und das ist keine Umstaendlichkeit: der update-Resolver verlangt
   *  `content` und `tags` (s. UNPUBLISH_PAGE). Sie kommen aus einem FRISCHEN
   *  fetchPage, nicht aus dem Snapshot — sonst schriebe das Depublizieren eine
   *  zwischenzeitliche Aenderung im Wiki stillschweigend zurueck. */
  async unpublishPage(id: number): Promise<void> {
    const page = await this.fetchPage(id);
    const data = await this.gql<{ pages: { update: { responseResult: ResponseResult } } }>(
      UNPUBLISH_PAGE,
      { id, content: page.content, tags: page.tags },
    );
    this.assertSucceeded(data.pages.update.responseResult, "unpublish");
  }

  /** Benennt die Seite serverseitig um (Id, Historie und Versionen bleiben). */
  async movePage(id: number, destinationPath: string): Promise<void> {
    const data = await this.gql<{ pages: { move: { responseResult: ResponseResult } } }>(MOVE_PAGE, {
      id, destinationPath, destinationLocale: this.opts.locale,
    });
    this.assertSucceeded(data.pages.move.responseResult, "move");
  }

  async deletePage(id: number): Promise<void> {
    const data = await this.gql<{ pages: { delete: { responseResult: ResponseResult } } }>(DELETE_PAGE, { id });
    this.assertSucceeded(data.pages.delete.responseResult, "delete");
  }
}
