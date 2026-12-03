import { files } from "@rollrook-ai/sdk";
import { MockHost } from "@rollrook-ai/sdk/mock";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import manifest from "../rollrook-plugin.json";
import { SlidesModel } from "../src/deck-model.js";
import { SlidesStore } from "../src/slides-store.js";
import { SlidesSync } from "../src/slides-sync.js";
import { deck, slide } from "./fixtures.js";

describe("SlidesStore", () => {
    let host: MockHost | undefined;

    beforeEach(() => {
        localStorage.clear();
        host = MockHost.install({ manifest, view_id: "worker", show_toolbar: false });
    });

    afterEach(() => {
        host?.uninstall();
    });

    it("migrates a schema 1 library on disk and keeps its decks", async () => {
        await files.write(SlidesSync.LIBRARY_PATH, JSON.stringify({ schema: 1, revision: 3, list_decks: [{ id: "d", title: "Old deck", slide_count: 1 }] }));
        await SlidesSync.write_deck(deck("d", "Old deck", [slide("s", "S")]));
        const store = new SlidesStore();
        await store.start();
        expect(store.library().schema).toBe(2);
        await store.run({ kind: "library", op: { kind: "archive_deck", deck_id: "d" } });
        const kept = await SlidesSync.read_library();
        expect(kept?.schema).toBe(2);
        expect(kept?.list_entries[0]?.archived_at).not.toBeNull();
        expect((await store.deck("d")).title).toBe("Old deck");
    });

    it("keeps each deck's entry in step with the deck", async () => {
        const store = new SlidesStore();
        await store.start();
        const made = deck("d", "Deck", [slide("a", "A")]);
        await store.run({ kind: "create_deck", deck: made, group_id: null });
        await store.run({ kind: "deck", deck_id: "d", op: { kind: "add_slide", slide: slide("b", "B"), index: 1 } });
        await store.run({ kind: "deck", deck_id: "d", op: { kind: "set_theme", accent: "rose" } });
        const entry = SlidesModel.entry(store.library(), "d");
        expect(entry.slide_count).toBe(2);
        expect(entry.accent).toBe("rose");
        expect((await SlidesSync.read_deck("d"))?.list_slides).toHaveLength(2);
    });

    it("deletes a deck's file and pictures for good, and only then", async () => {
        const store = new SlidesStore();
        await store.start();
        await store.run({ kind: "create_deck", deck: deck("d", "Deck", []), group_id: null });
        await store.write_asset("d", "a", "data:image/png;base64,AAAA");
        await store.run({ kind: "deck", deck_id: "d", op: { kind: "add_asset", asset: { id: "a", name: "A", mime: "image/png", width: 1, height: 1, bytes: 26, added_at: "" } } });
        await store.run({ kind: "library", op: { kind: "archive_deck", deck_id: "d" } });
        expect(await SlidesSync.read_asset("d", "a")).toBe("data:image/png;base64,AAAA");
        await store.run({ kind: "delete_deck", deck_id: "d" });
        expect(store.library().list_entries).toEqual([]);
        expect(await SlidesSync.read_deck("d")).toBeUndefined();
        expect(await SlidesSync.read_asset("d", "a")).toBeUndefined();
    });

    it("copies a deck with its pictures into the same group", async () => {
        const store = new SlidesStore();
        await store.start();
        await store.run({ kind: "library", op: { kind: "create_group", group: { id: "g", name: "Talks", is_collapsed: false, created_at: "" } } });
        await store.run({ kind: "create_deck", deck: deck("d", "Deck", [slide("a", "A")]), group_id: "g" });
        await store.write_asset("d", "p", "data:image/png;base64,BBBB");
        await store.run({ kind: "deck", deck_id: "d", op: { kind: "add_asset", asset: { id: "p", name: "P", mime: "image/png", width: 1, height: 1, bytes: 26, added_at: "" } } });
        await store.run({ kind: "duplicate_deck", deck_id: "d", new_deck_id: "e" });
        expect(SlidesModel.entry(store.library(), "e")).toMatchObject({ title: "Deck copy", group_id: "g" });
        expect(await SlidesSync.read_asset("e", "p")).toBe("data:image/png;base64,BBBB");
    });

    it("refuses changing an entry directly", async () => {
        const store = new SlidesStore();
        await store.start();
        await expect(store.run({ kind: "library", op: { kind: "remove_deck", deck_id: "x" } })).rejects.toThrow(/with the deck/);
    });
});
