// vendored from code-kit@0.131.1, src/ts/pure/bytes-hex.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Bytes as lower-case hexadecimal text, two characters per byte, no separator (`[0, 15, 255]` → `"000fff"`). The one place this loop lives.
 *
 *  Origin (Welle 45, k1): seven private copies of `Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")`: code-kit `web/asset-store.ts`
 *  (`subtleSha256Hex`), `web/key-envelope.ts` (`hex`), `pure/mcp-auth.ts` (`generateToken`), and in obsidian-kit `apps/epub-exporter/core/uuid.ts`,
 *  `apps/pseudonymizer/obsidian/table-store.ts` (`toHex`) and `device-files.ts`. All seven answer the same on every input: lower case, no separator, a byte
 *  below 16 keeps its leading zero. Take the upper-case form with `.toUpperCase()` of the result, a separator by splitting the result in pairs; neither
 *  is a parameter here, because no copy needed one.
 *
 *  Takes any `ArrayLike<number>` of byte values (`Uint8Array`, a `Buffer`, a plain array; for an `ArrayBuffer` pass `new Uint8Array(buffer)`). A value outside
 *  0..255 is not a byte; it is masked to its low eight bits, as a `Uint8Array` would store it, so the result is always `2 × length` characters of `[0-9a-f]`. Pure. */
export function bytesToHex(bytes: ArrayLike<number>): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) out += HEX[(bytes[i] ?? 0) & 0xff];
  return out;
}

const HEX: readonly string[] = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0"));
