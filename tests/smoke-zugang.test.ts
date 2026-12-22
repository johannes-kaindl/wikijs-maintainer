import { describe, expect, it } from "vitest";
import { zugangAusSchluesselbund } from "../scripts/smoke-zugang";

const eintrag = (acct: string, key: string) => (args: string[]): string =>
  args.includes("-w") ? `${key}\n` : `    "acct"<blob>="${acct}"\n`;

describe("zugangAusSchluesselbund", () => {
  it("liest Wiki-URL (Konto) und Schlüssel (Passwort)", () => {
    expect(zugangAusSchluesselbund("d", eintrag("https://wiki.example", "k"))).toEqual({ baseUrl: "https://wiki.example", apiKey: "k" });
  });

  it("nennt bei fehlendem Eintrag den Anlege-Befehl ohne Schlüssel auf der Befehlszeile", () => {
    const fehlt = (): string => { throw new Error("not found"); };
    expect(() => zugangAusSchluesselbund("d", fehlt)).toThrow(/add-generic-password -U -s d -a <Wiki-URL> -w$/);
  });

  it("lehnt ein Konto ohne http ab", () => {
    expect(() => zugangAusSchluesselbund("d", eintrag("name", "k"))).toThrow(/Konto die Wiki-URL/);
  });
});
