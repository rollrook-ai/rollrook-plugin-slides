import { assistant } from "@rollrook-ai/sdk";
import type { JsonObject } from "@rollrook-ai/sdk";
import manifest from "../rollrook-plugin.json";
import { SlidesModel } from "./deck-model.js";
import type { SlidesSeed } from "./slides-store.js";
import { SlidesStore } from "./slides-store.js";
import { SlidesTools } from "./slides-tools.js";

let initial: () => SlidesSeed = () => ({ library: SlidesModel.empty_library(), list_decks: [], map_assets: new Map() });

if (import.meta.env.DEV) {
    const { MockHost } = await import("@rollrook-ai/sdk/mock");
    MockHost.install({ manifest });
    const { DemoData } = await import("./demo-data.js");
    initial = () => DemoData.seed(new Date());
}

/**
 * The hidden page RollRook keeps loaded: it owns the decks and answers the
 * assistant's tools.
 */
class SlidesBackground {
    private readonly store = new SlidesStore(initial);
    private readonly tools = new SlidesTools(this.store);

    async start(): Promise<void> {
        for (const name of SlidesTools.LIST_TOOLS) {
            const run = (input: JsonObject) => this.tools.run(name, input);
            assistant.tool(name, SlidesTools.LIST_CONFIRMED_TOOLS.includes(name)
                ? { run, preview: (input: JsonObject) => this.tools.preview(name, input) }
                : { run });
        }
        await this.store.start();
    }
}

new SlidesBackground().start().catch((err: unknown) => console.error(err));
