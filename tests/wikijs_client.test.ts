import { beforeEach, describe, expect, it, vi } from "vitest";
import { requestUrl } from "obsidian";
import type { MockFn } from "./vendor/kit/obsidian-mock";
import { installWindowTimers } from "./vendor/kit/window-timers";
import { WikiClient, WikiError } from "../src/wikijs/client";

// Testumgebung ist "node" (vitest.config.ts) — es gibt kein globales `window`, `client.ts` nutzt
// es aber als Timer-Port fuer `withTimeout`. Der Kit-Shim stellt es bereit (delegiert je Aufruf an
// `globalThis`, greift also auch unter `vi.useFakeTimers()`).
installWindowTimers();

const OPTS = { baseUrl: "https://wiki.example.org/", token: "K", locale: "de", timeoutMs: 5000 };

const antwort = (body: unknown, status = 200): { status: number; text: string } => ({ status, text: JSON.stringify(body) });

function reply(body: unknown, status = 200): void {
  (requestUrl as unknown as MockFn).mockImplementation(() => Promise.resolve(antwort(body, status)));
}

describe("WikiClient", () => {
  beforeEach(() => {
    (requestUrl as unknown as MockFn).mockClear();
  });

  it("spricht /graphql und schickt den Bearer-Token", async () => {
    reply({ data: { pages: { list: [] } } });
    await new WikiClient(OPTS).listPages();
    const call = (requestUrl as unknown as MockFn).mock.calls[0]?.[0] as {
      url: string;
      method: string;
      headers: Record<string, string>;
    };
    expect(call.url).toBe("https://wiki.example.org/graphql");
    expect(call.method).toBe("POST");
    expect(call.headers.Authorization).toBe("Bearer K");
  });

  it("liefert die Seitenliste als RemotePage[]", async () => {
    reply({ data: { pages: { list: [{ id: 3, path: "a/b", title: "T", updatedAt: "2026-01-01T00:00:00Z" }] } } });
    const pages = await new WikiClient(OPTS).listPages();
    expect(pages).toEqual([{ id: 3, path: "a/b", title: "T", updatedAt: "2026-01-01T00:00:00Z" }]);
  });

  // Pfad allein identifiziert in Wiki.js keine Seite; ein Wiki kann `home` in mehreren Sprachen fuehren.
  it("fragt die Sprache mit ab und reicht nur Seiten der eingestellten Sprache weiter", async () => {
    reply({
      data: {
        pages: {
          list: [
            { id: 1, path: "home", locale: "en", title: "Home", updatedAt: "T1" },
            { id: 2, path: "home", locale: "de", title: "Start", updatedAt: "T2" },
          ],
        },
      },
    });
    const pages = await new WikiClient(OPTS).listPages();
    const query = JSON.parse(((requestUrl as unknown as MockFn).mock.calls.at(-1)?.[0] as { body: string }).body).query as string;
    expect(query).toMatch(/list\([^)]*\)\s*\{[^}]*\blocale\b/);
    expect(pages.map((p) => p.id)).toEqual([2]);
  });

  it("wirft WikiError kind=auth bei 401", async () => {
    reply({}, 401);
    await expect(new WikiClient(OPTS).listPages()).rejects.toMatchObject({ kind: "auth" });
  });

  it("wirft WikiError kind=graphql und traegt die Server-Meldung", async () => {
    reply({ errors: [{ message: "Unknown field" }] });
    await expect(new WikiClient(OPTS).listPages()).rejects.toMatchObject({
      kind: "graphql",
      message: expect.stringContaining("Unknown field"),
    });
  });

  it("meldet ein fehlgeschlagenes responseResult als Fehler statt es zu verschlucken", async () => {
    reply({ data: { pages: { create: { responseResult: { succeeded: false, message: "Path exists" }, page: null } } } });
    await expect(
      new WikiClient(OPTS).createPage({ path: "a", title: "T", description: "", tags: [], content: "x", published: true }),
    ).rejects.toMatchObject({ kind: "graphql", message: expect.stringContaining("Path exists") });
  });

  it("gibt bei Erfolg id und updatedAt der neuen Seite zurueck", async () => {
    reply({
      data: { pages: { create: { responseResult: { succeeded: true }, page: { id: 9, updatedAt: "2026-02-02T00:00:00Z" } } } },
    });
    const created = await new WikiClient(OPTS).createPage({ path: "a", title: "T", description: "", tags: [], content: "x", published: true });
    expect(created).toEqual({ id: 9, updatedAt: "2026-02-02T00:00:00Z" });
  });

  // Die Sichtbarkeit kommt aus der Notiz. Fest verdrahtet (`isPublished: true` im Dokument) nahm
  // jeder Push eine bewusst depublizierte Seite wieder online.
  describe("Sichtbarkeit", () => {
    const sent = () => {
      const body = ((requestUrl as unknown as MockFn).mock.calls.at(-1)?.[0] as { body: string }).body;
      return JSON.parse(body) as { query: string; variables: Record<string, unknown> };
    };
    const input = { path: "a", title: "T", description: "", tags: [], content: "x" };

    it("createPage reicht published=false als Variable isPublished durch", async () => {
      reply({ data: { pages: { create: { responseResult: { succeeded: true }, page: { id: 9, updatedAt: "T" } } } } });
      await new WikiClient(OPTS).createPage({ ...input, published: false });
      expect(sent().variables.isPublished).toBe(false);
      expect(sent().query).toContain("isPublished: $isPublished");
      expect(sent().query).not.toMatch(/isPublished:\s*true/);
    });

    it("updatePage reicht published=false durch und setzt nie ein festes true", async () => {
      reply({ data: { pages: { update: { responseResult: { succeeded: true }, page: { updatedAt: "T" } } } } });
      await new WikiClient(OPTS).updatePage(9, { ...input, published: false });
      expect(sent().variables.isPublished).toBe(false);
      expect(sent().query).toContain("isPublished: $isPublished");
      expect(sent().query).not.toMatch(/isPublished:\s*true/);
    });

    it("updatePage mit published=true veroeffentlicht", async () => {
      reply({ data: { pages: { update: { responseResult: { succeeded: true }, page: { updatedAt: "T" } } } } });
      await new WikiClient(OPTS).updatePage(9, { ...input, published: true });
      expect(sent().variables.isPublished).toBe(true);
    });
  });

  it("movePage schickt Id, Zielpfad und Sprache und meldet ein abgelehntes Verschieben", async () => {
    reply({ data: { pages: { move: { responseResult: { succeeded: true } } } } });
    await new WikiClient(OPTS).movePage(9, "neu/pfad");
    const body = JSON.parse(((requestUrl as unknown as MockFn).mock.calls.at(-1)?.[0] as { body: string }).body);
    expect(body.query).toContain("move(id: $id");
    expect(body.variables).toMatchObject({ id: 9, destinationPath: "neu/pfad", destinationLocale: "de" });
    reply({ data: { pages: { move: { responseResult: { succeeded: false, message: "Page exists" } } } } });
    await expect(new WikiClient(OPTS).movePage(9, "x")).rejects.toMatchObject({ kind: "graphql", message: expect.stringContaining("Page exists") });
  });

  it("liest fuer den Drift-Guard nur updatedAt", async () => {
    reply({ data: { pages: { single: { updatedAt: "2026-03-03T00:00:00Z" } } } });
    expect(await new WikiClient(OPTS).fetchUpdatedAt(9)).toBe("2026-03-03T00:00:00Z");
  });

  it("wirft kind=timeout, wenn die Antwort laenger braucht als erlaubt", async () => {
    (requestUrl as unknown as MockFn).mockImplementation(() => new Promise(() => undefined));
    const client = new WikiClient({ ...OPTS, timeoutMs: 10 });
    await expect(client.listPages()).rejects.toMatchObject({ kind: "timeout" });
  });

  it("faengt auch einen synchronen Wurf von requestUrl als kind=network", async () => {
    (requestUrl as unknown as MockFn).mockImplementation(() => {
      throw new Error("invalid URL");
    });
    await expect(new WikiClient(OPTS).listPages()).rejects.toMatchObject({ kind: "network" });
  });

  it("schwaerzt den API-Schluessel in der Meldung eines Netzfehlers", async () => {
    const token = "geheim-0123456789";
    (requestUrl as unknown as MockFn).mockImplementation(() => Promise.reject(new Error(`refused Bearer ${token}`)));
    await expect(new WikiClient({ ...OPTS, token }).listPages()).rejects.toMatchObject({
      kind: "network",
      message: expect.not.stringContaining(token),
    });
  });

  it("wirft kind=auth bei 403 und kind=network bei 502", async () => {
    reply({}, 403);
    await expect(new WikiClient(OPTS).listPages()).rejects.toMatchObject({ kind: "auth", message: "HTTP 403" });
    reply({}, 502);
    await expect(new WikiClient(OPTS).listPages()).rejects.toMatchObject({ kind: "network", message: "HTTP 502" });
  });

  it("wirft kind=network, wenn requestUrl selbst fehlschlaegt", async () => {
    (requestUrl as unknown as MockFn).mockImplementation(() => Promise.reject(new Error("ECONNREFUSED")));
    await expect(new WikiClient(OPTS).listPages()).rejects.toMatchObject({ kind: "network" });
  });

  it("bricht mit lesbarer Meldung ab, statt einen Nicht-Latin-1-Schluessel in den Header zu schicken", async () => {
    // Header-Werte sind ByteStrings (Latin-1): ein Schluessel mit z.B. "•" (U+2022)
    // liesse `requestUrl`/`fetch` erst beim Senden mit einem kryptischen
    // "Cannot convert argument to a ByteString"-Fehler sterben. Der Client prueft
    // deshalb VOR dem Request, statt die Konvertierung ueber die Klippe laufen zu
    // lassen — requestUrl darf dafuer gar nicht erst aufgerufen werden.
    reply({ data: { pages: { list: [] } } });
    const client = new WikiClient({ ...OPTS, token: "•".repeat(3) });
    await expect(client.listPages()).rejects.toMatchObject({
      kind: "invalid",
      message: expect.stringContaining("Latin-1"),
    });
    expect((requestUrl as unknown as MockFn).mock.calls.length).toBe(0);
  });

  it("normalisiert einen nicht-JSON-Antwortkoerper (z.B. Proxy-Fehlerseite bei 200) zu WikiError", async () => {
    // Eine 502-HTML-Seite hinter Caddy bei neustartendem Container ist der Normalfall
    // dieser Instanz, nicht die Ausnahme: der Koerper ist kein JSON.
    (requestUrl as unknown as MockFn).mockImplementation(() => Promise.resolve({ status: 200, text: "<html>502 Bad Gateway</html>" }));
    await expect(new WikiClient(OPTS).listPages()).rejects.toMatchObject({ kind: "network" });
  });

  it("WikiError traegt kind als eigenes Feld", () => {
    const err = new WikiError("auth", "nope");
    expect(err).toBeInstanceOf(Error);
    expect(err.kind).toBe("auth");
  });

  // Important 3(b): Wiki.js liefert `pages.single: null` fuer eine geloeschte Seite.
  // Ungeschuetzt dereferenziert der Client das (`data.pages.single.updatedAt`) und wirft
  // einen rohen TypeError statt eines normalisierten WikiError — bricht "Fehler sind
  // normalisiert". Die Haertung gilt fuer fetchPage UND fetchUpdatedAt, nicht nur fuer
  // den remote-deleted-Fall in SyncService.
  it("fetchUpdatedAt auf eine geloeschte Seite (single: null) wirft WikiError statt TypeError", async () => {
    reply({ data: { pages: { single: null } } });
    await expect(new WikiClient(OPTS).fetchUpdatedAt(9)).rejects.toMatchObject({ kind: "graphql" });
  });

  it("fetchPage auf eine geloeschte Seite (single: null) wirft WikiError statt TypeError", async () => {
    reply({ data: { pages: { single: null } } });
    await expect(new WikiClient(OPTS).fetchPage(9)).rejects.toMatchObject({ kind: "graphql" });
  });
});

describe("WikiClient.unpublishPage — Wiki.js verlangt content und tags", () => {
  // Gemessen am 2026-08-12 gegen die echte Instanz: `pages.update` deklariert
  // `content` und `tags` im Schema als optional, der Resolver besteht aber auf
  // beiden. Fehlt `content`, antwortet er mit `PageEmptyContent` (6004); fehlt
  // `tags`, wirft er intern `Cannot read properties of undefined (reading 'map')`
  // — und zwar NACHDEM er die Seite bereits geaendert hat. Die Introspektion aus
  // docs/LAB.md konnte das nicht zeigen; nur der Aufruf gegen die Instanz.
  beforeEach(() => {
    (requestUrl as unknown as MockFn).mockClear();
  });

  it("holt die Seite und schickt ihren aktuellen Inhalt samt tags zurueck", async () => {
    const calls: Record<string, unknown>[] = [];
    (requestUrl as unknown as MockFn).mockImplementation((opts: { body: string }) => {
      const body = JSON.parse(opts.body) as { query: string; variables: Record<string, unknown> };
      calls.push(body.variables);
      if (body.query.includes("single")) {
        return Promise.resolve(antwort({ data: { pages: { single: { id: 5, path: "a", title: "T", description: "",
            content: "der aktuelle Wiki-Text", updatedAt: "T1", tags: [{ tag: "eins" }, { tag: "zwei" }] } } } }));
      }
      return Promise.resolve(antwort({ data: { pages: { update: { responseResult: { succeeded: true }, page: { updatedAt: "T2" } } } } }));
    });

    await new WikiClient(OPTS).unpublishPage(5);

    expect(calls).toHaveLength(2);
    expect(calls[1]).toMatchObject({ id: 5, content: "der aktuelle Wiki-Text", tags: ["eins", "zwei"] });
  });

  it("schickt den FRISCH geholten Inhalt, nicht einen mitgegebenen — sonst dreht das Depublizieren eine fremde Aenderung zurueck", async () => {
    let updateContent: unknown = null;
    (requestUrl as unknown as MockFn).mockImplementation((opts: { body: string }) => {
      const body = JSON.parse(opts.body) as { query: string; variables: Record<string, unknown> };
      if (body.query.includes("single")) {
        return Promise.resolve(antwort({ data: { pages: { single: { id: 5, path: "a", title: "T", description: "",
            content: "INZWISCHEN IM WIKI GEAENDERT", updatedAt: "T9", tags: [] } } } }));
      }
      updateContent = body.variables.content;
      return Promise.resolve(antwort({ data: { pages: { update: { responseResult: { succeeded: true }, page: { updatedAt: "T9" } } } } }));
    });

    await new WikiClient(OPTS).unpublishPage(5);

    expect(updateContent).toBe("INZWISCHEN IM WIKI GEAENDERT");
  });

  it("meldet einen leeren tags-Wert als leere Liste statt als undefined", async () => {
    let updateTags: unknown = "nicht gesetzt";
    (requestUrl as unknown as MockFn).mockImplementation((opts: { body: string }) => {
      const body = JSON.parse(opts.body) as { query: string; variables: Record<string, unknown> };
      if (body.query.includes("single")) {
        return Promise.resolve(antwort({ data: { pages: { single: { id: 5, path: "a", title: "T", description: "",
            content: "x", updatedAt: "T1", tags: null } } } }));
      }
      updateTags = body.variables.tags;
      return Promise.resolve(antwort({ data: { pages: { update: { responseResult: { succeeded: true }, page: { updatedAt: "T2" } } } } }));
    });

    await new WikiClient(OPTS).unpublishPage(5);

    expect(updateTags).toEqual([]);
  });
});

describe("WikiClient — Auth-Fehler kommen bei Wiki.js über den GraphQL-Kanal", () => {
  // Gemessen 2026-08-12: Ein ungueltiger Schluessel fuehrt NICHT zu HTTP 401/403.
  // Wiki.js antwortet mit HTTP 200 und einem GraphQL-Fehler "Forbidden" (beim
  // Schreiben) bzw. "You are not authorized to view this page" (beim Lesen). Ohne
  // Sonderbehandlung landet das als kind:"graphql" — und die Oberflaeche sagt dem
  // Nutzer "Forbidden", statt ihn auf den Schluessel zu stossen.
  beforeEach(() => {
    (requestUrl as unknown as MockFn).mockClear();
  });

  const replyWithGraphqlError = (message: string): void => {
    (requestUrl as unknown as MockFn).mockImplementation(() =>
      Promise.resolve(antwort({ errors: [{ message }] })),
    );
  };

  it("erkennt \"Forbidden\" als Authentifizierungsproblem", async () => {
    replyWithGraphqlError("Forbidden");
    await expect(new WikiClient(OPTS).listPages()).rejects.toMatchObject({ kind: "auth" });
  });

  it("erkennt die Lese-Ablehnung als Authentifizierungsproblem", async () => {
    replyWithGraphqlError("You are not authorized to view this page.");
    await expect(new WikiClient(OPTS).listPages()).rejects.toMatchObject({ kind: "auth" });
  });

  it("laesst einen fachlichen GraphQL-Fehler weiterhin graphql sein", async () => {
    replyWithGraphqlError('Unknown field "foo" on type "PageQuery".');
    await expect(new WikiClient(OPTS).listPages()).rejects.toMatchObject({ kind: "graphql" });
  });
});
