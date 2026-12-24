// vendored from obsidian-kit@0.164.6, src/pure/insecure-hosts.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { mayCarryCredentials } from "./loopback";

// Lifted out of wikijs-maintainer and anysource-sideloader (Welle 48), which answered the same question with the same settings field
// `insecureHttpHosts`: may a token go over http to a foreign host? Only with the user's release for exactly that `host:port`.
// Differences of the two copies, settled: the wikijs copy trimmed the address and checked `URL.canParse` (a setting field holds what was typed,
// and a bare `new URL` would throw); the sideloader copy filtered non-strings the same way, but took `String(a)`/no trim. The safer, more
// robust one wins: trim, parse-guard, string filter.

/** The host (`host:port`) of an address when a token may go there only with a release (http to a foreign machine); otherwise `null`.
 *  https and this machine (loopback) need no release and give `null`; so does anything that does not parse. Leading and trailing blanks are ignored. */
export function insecureHostOf(url: string): string | null {
  const trimmed = url.trim();
  if (!URL.canParse(trimmed) || mayCarryCredentials(trimmed)) return null;
  const parsed = new URL(trimmed);
  return parsed.protocol === "http:" ? parsed.host : null;
}

/** Reads the `insecureHttpHosts` setting from stored data: an array keeps its strings, anything else gives `fallback`. For `validateSettings`. */
export function parseInsecureHosts(value: unknown, fallback: string[]): string[] {
  return Array.isArray(value) ? value.filter((h): h is string => typeof h === "string") : fallback;
}

/** The list with `host` switched on or off (no duplicates, the order of the others kept). Returns a new array. */
export function withInsecureHost(hosts: readonly string[], host: string, on: boolean): string[] {
  const others = hosts.filter((h) => h !== host);
  return on ? [...others, host] : others;
}

/** Is a token to this address released? https and this machine need no release and give `false`; only an http address of a foreign host whose `host:port` is in the list gives `true`. */
export function allowsInsecureHttp(url: string, hosts: readonly string[]): boolean {
  const host = insecureHostOf(url);
  return host !== null && hosts.includes(host);
}
