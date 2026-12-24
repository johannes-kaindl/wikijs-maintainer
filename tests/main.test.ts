import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { App } from "obsidian";
import { findVendoredCss, missingKitCss } from "./vendor/kit/kit-css";
import { runCli } from "./vendor/kit/obsidian-mock";
import { validateCliEnvelope, validateCliStatus } from "../src/vendor/kit/cli-contract";
import WikijsMaintainerPlugin from "../src/main";

describe("WikijsMaintainerPlugin (Verdrahtung)", () => {
  it("mountet die Kit-App beim Laden: vier plus ein Befehl, Einstellungs-Tab, Naht für die Treiber", async () => {
    const plugin = new WikijsMaintainerPlugin(new App() as never, { id: "wikijs-maintainer", name: "Wiki.js Maintainer", version: "0.0.0" } as never);
    await plugin.onload();
    expect((plugin as unknown as { commands: { id: string }[] }).commands.map((c) => c.id).sort()).toEqual(
      ["import-existing", "pull-current-note", "push-all-changes", "push-current-note", "show-sync-status"],
    );
    expect((plugin as unknown as { settingTabs: unknown[] }).settingTabs).toHaveLength(1);
    const seam = plugin as unknown as { settings: { syncRoot: string }; saveSettings: unknown; testConnection: unknown };
    expect(seam.settings.syncRoot).toBe("_published");
    expect(typeof seam.saveSettings).toBe("function");
    expect(typeof seam.testConnection).toBe("function");
  });

  it("meldet Status, die lesenden Aktionen und push am Obsidian-CLI an; ohne Zugangsdaten verweigern sie", async () => {
    const plugin = new WikijsMaintainerPlugin(new App() as never, { id: "wikijs-maintainer", name: "Wiki.js Maintainer", version: "0.0.0" } as never);
    await plugin.onload();
    const names = ["status", "plan", "import-preview", "test-connection", "push"].map((a) => `wikijs-maintainer:${a}`);
    expect(Object.keys((plugin as unknown as { cliHandlers: object }).cliHandlers)).toEqual(names);
    const answer = async (name: string): Promise<unknown> => JSON.parse(await runCli(plugin, name, { format: "json" }));
    const status = await answer(names[0] as string);
    expect(validateCliStatus(status)).toEqual([]);
    expect(status).toMatchObject({ data: { state: { url_set: false, api_key_set: false } } });
    for (const name of names.slice(1)) {
      const env = await answer(name);
      expect(validateCliEnvelope(env)).toEqual([]);
      // push braucht eine Notiz (path=): ohne sie scheitert schon der Aufruf.
      expect(env).toMatchObject({ ok: false, error: { code: name.endsWith(":push") ? "usage" : "refused" } });
    }
  });

  it("styles.css trägt jede vendorte Kit-Stil-Konstante (WIKIJS_MAINTAINER_CSS)", () => {
    expect(findVendoredCss("src/vendor").map((v) => v.name)).toContain("WIKIJS_MAINTAINER_CSS");
    expect(missingKitCss("src/vendor", readFileSync("styles.css", "utf8"))).toEqual([]);
  });
});
