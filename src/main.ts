// Verdrahtung: der gesamte Code der App lebt im Kit (obsidian-kit `src/apps/wikijs-maintainer/`, vendort nach `src/vendor/kit-app/`).
import { Plugin } from "obsidian";
import { mountWikijsMaintainer } from "./vendor/kit-app/wikijs-maintainer/index";

export default class WikijsMaintainerPlugin extends Plugin {
  async onload(): Promise<void> {
    await mountWikijsMaintainer(this);
  }
}
