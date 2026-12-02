// Der reine Teil der vendorten App (`src/vendor/kit-app/wikijs-maintainer/core/`) muss frei von obsidian-Importen bleiben — das ist die Zusicherung,
// dass die Rechenlogik ohne Obsidian testbar ist.
//
// Bewusst ein Script statt eines grep-Einzeilers in package.json: der Einzeiler
// hatte nur `from '…'` mit einfachen Anfuehrungszeichen erfasst und war damit
// gegen den eigenen Code (doppelte Anfuehrungszeichen) wirkungslos.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = "src/vendor/kit-app/wikijs-maintainer/core";
const FORBIDDEN = /(?:from|import)\s*\(?\s*["'](obsidian)(\/[^"']*)?["']/;

function walk(dir) {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

if (!existsSync(ROOT)) {
  console.error(`check:pure: ${ROOT} fehlt — Vendoring unvollstaendig`);
  process.exit(1);
}
const offenders = walk(ROOT)
  .filter((file) => file.endsWith(".ts"))
  .filter((file) => FORBIDDEN.test(readFileSync(file, "utf8")));

if (offenders.length > 0) {
  console.error(`${ROOT} darf kein obsidian importieren:`);
  for (const file of offenders) console.error(`  ${file}`);
  process.exit(1);
}

console.log(`check:pure: ${ROOT} ist frei von obsidian`);
