import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { App } from "obsidian";
import { findVendoredCss, missingKitCss } from "./vendor/kit/kit-css";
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

  it("styles.css trägt jede vendorte Kit-Stil-Konstante (WIKIJS_MAINTAINER_CSS)", () => {
    expect(findVendoredCss("src/vendor").map((v) => v.name)).toContain("WIKIJS_MAINTAINER_CSS");
    expect(missingKitCss("src/vendor", readFileSync("styles.css", "utf8"))).toEqual([]);
  });
});
