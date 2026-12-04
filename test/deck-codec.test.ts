import { describe, expect, it } from "vitest";
import { SlidesCodec } from "../src/deck-codec.js";
import { SlidesModel } from "../src/deck-model.js";
import { SlidesError } from "../src/slides-error.js";
import { SlidesSync } from "../src/slides-sync.js";
import { NOW, deck, slide } from "./fixtures.js";

describe("SlidesCodec.library", () => {
    it("migrates a schema 1 library, which had no groups or archive, to schema 2", () => {
        const raw = {
            schema: 1,
            revision: 7,
            list_decks: [
                { id: "d-1", title: "First", created_at: "2026-01-01", updated_at: "2026-01-02", slide_count: 3, first_slide_id: "s-1", accent: "jade" },
                { id: "d-2", title: "Second", created_at: "2026-01-01", updated_at: "2026-01-02", slide_count: 0, first_slide_id: null, accent: "nonsense" },
            ],
        };
        const library = SlidesCodec.library(raw);
        expect(library.schema).toBe(SlidesModel.LIBRARY_SCHEMA);
        expect(library.revision).toBe(7);
        expect(library.list_groups).toEqual([]);
        expect(library.list_entries.map((entry) => [entry.id, entry.group_id, entry.archived_at])).toEqual([["d-1", null, null], ["d-2", null, null]]);
        expect(library.list_entries[0]?.accent).toBe("jade");
        expect(library.list_entries[1]?.accent).toBe("iris");
    });

    it("reads a schema 2 library back as written, groups and archive included", () => {
        let library = SlidesModel.empty_library();
        library = SlidesModel.apply_library(library, { kind: "create_group", group: { id: "g", name: "Talks", is_collapsed: true, created_at: "" } }, NOW);
        library = SlidesModel.apply_library(library, { kind: "put_entry", entry: SlidesModel.entry_of(deck("d", "D", []), undefined, "g") }, NOW);
        library = SlidesModel.apply_library(library, { kind: "archive_deck", deck_id: "d" }, NOW);
        expect(SlidesCodec.library(JSON.parse(JSON.stringify(library)))).toEqual(library);
    });

    it("drops a group a deck names that the library lacks", () => {
        const raw = { schema: 2, revision: 1, list_groups: [], list_entries: [{ id: "d", title: "D", group_id: "gone", archived_at: null }] };
        expect(SlidesCodec.library(raw).list_entries[0]?.group_id).toBeNull();
    });

    it("refuses a library from a newer version and one that is not an object", () => {
        expect(() => SlidesCodec.library({ schema: 99 })).toThrow(/newer/);
        expect(() => SlidesCodec.library([])).toThrow(SlidesError);
    });
});

describe("SlidesCodec.deck", () => {
    it("round-trips a deck and fills fields an older slide lacks", () => {
        const item = deck("d", "Deck", [slide("a", "A")]);
        expect(SlidesCodec.deck(JSON.parse(JSON.stringify(item)))).toEqual(item);
        const sparse = SlidesCodec.deck({ id: "d", title: "T", list_slides: [{ id: "s", layout: "quote", quote: "Q" }] });
        expect(sparse.list_slides[0]?.transition).toBe("fade");
        expect(sparse.list_slides[0]?.list_bullets).toEqual([]);
        expect(sparse.theme).toEqual(SlidesModel.default_theme());
    });

    it("refuses a slide with no id", () => {
        expect(() => SlidesCodec.deck({ id: "d", list_slides: [{ layout: "title" }] })).toThrow(/no id/);
    });
});

describe("SlidesSync", () => {
    it("reads back every command it sends", () => {
        const item = deck("d", "Deck", [slide("a", "A")]);
        const list_commands = [
            { kind: "create_deck", deck: item, group_id: "g" },
            { kind: "deck", deck_id: "d", op: { kind: "move_slide", slide_id: "a", index: 0 } },
            { kind: "deck", deck_id: "d", op: { kind: "set_notes", slide_id: "a", notes: "Say this" } },
            { kind: "library", op: { kind: "move_deck", deck_id: "d", group_id: null, index: 2 } },
            { kind: "duplicate_deck", deck_id: "d", new_deck_id: "e" },
            { kind: "delete_deck", deck_id: "d" },
        ] as const;
        for (const command of list_commands) {
            expect(SlidesSync.command(SlidesCodec.json(command))).toEqual(command);
        }
    });

    it("refuses paths built from ids that are not ids", () => {
        expect(SlidesSync.asset_path("d-1", "a-1")).toBe("assets/d-1/a-1.txt");
        expect(() => SlidesSync.deck_path("../library")).toThrow(SlidesError);
        expect(() => SlidesSync.asset_path("d", "a/../../x")).toThrow(SlidesError);
    });

    it("ignores messages that are not its own", () => {
        expect(SlidesSync.receive({ from_view_id: "page", from_instance_id: "x", message: { type: "command", op_id: "o", command: { kind: "explode" } } })).toBeUndefined();
        expect(SlidesSync.receive({ from_view_id: "page", from_instance_id: "x", message: "hello" })).toBeUndefined();
    });
});
