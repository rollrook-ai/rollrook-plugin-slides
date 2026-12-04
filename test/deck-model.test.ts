import { describe, expect, it } from "vitest";
import type { DeckGroup, Library } from "../src/deck-model.js";
import { SlidesModel } from "../src/deck-model.js";
import { SlidesError } from "../src/slides-error.js";
import { NOW, deck, slide } from "./fixtures.js";

function group(id: string, name: string): DeckGroup {
    return { id, name, is_collapsed: false, created_at: NOW.toISOString() };
}

function library_with(list_ids: string[]): Library {
    let library = SlidesModel.empty_library();
    for (const id of [...list_ids].reverse()) {
        library = SlidesModel.apply_library(library, { kind: "put_entry", entry: SlidesModel.entry_of(deck(id, id, []), undefined) }, NOW);
    }
    return library;
}

describe("SlidesModel.apply_deck", () => {
    it("adds, moves and deletes slides, counting each change", () => {
        let item = deck("d", "Deck", [slide("a", "A"), slide("b", "B")]);
        item = SlidesModel.apply_deck(item, { kind: "add_slide", slide: slide("c", "C"), index: 1 }, NOW);
        expect(item.list_slides.map((each) => each.id)).toEqual(["a", "c", "b"]);
        item = SlidesModel.apply_deck(item, { kind: "move_slide", slide_id: "a", index: 2 }, NOW);
        expect(item.list_slides.map((each) => each.id)).toEqual(["c", "b", "a"]);
        item = SlidesModel.apply_deck(item, { kind: "delete_slide", slide_id: "b" }, NOW);
        expect(item.list_slides.map((each) => each.id)).toEqual(["c", "a"]);
        expect(item.revision).toBe(3);
        expect(item.updated_at).toBe(NOW.toISOString());
    });

    it("changes a slide's notes and nothing else of it", () => {
        const item = deck("d", "Deck", [{ ...slide("a", "A"), html: "<p>kept</p>" }]);
        const next = SlidesModel.apply_deck(item, { kind: "set_notes", slide_id: "a", notes: "Say this" }, NOW);
        expect(next.list_slides[0]).toEqual({ ...item.list_slides[0], notes: "Say this" });
        expect(() => SlidesModel.apply_deck(item, { kind: "set_notes", slide_id: "a", notes: "x".repeat(SlidesModel.NOTES_MAX + 1) }, NOW)).toThrow(SlidesError);
        expect(() => SlidesModel.apply_deck(item, { kind: "set_notes", slide_id: "gone", notes: "" }, NOW)).toThrow(SlidesError);
    });

    it("leaves the deck it was given unchanged", () => {
        const item = deck("d", "Deck", [slide("a", "A")]);
        SlidesModel.apply_deck(item, { kind: "rename_deck", title: "Other" }, NOW);
        expect(item.title).toBe("Deck");
    });

    it("refuses a slide id the deck has, a slide it lacks, and a picture it does not keep", () => {
        const item = deck("d", "Deck", [slide("a", "A")]);
        expect(() => SlidesModel.apply_deck(item, { kind: "add_slide", slide: slide("a", "Again"), index: 0 }, NOW)).toThrow(SlidesError);
        expect(() => SlidesModel.apply_deck(item, { kind: "delete_slide", slide_id: "x" }, NOW)).toThrow(SlidesError);
        const with_picture = { ...slide("p", "P"), layout: "image" as const, image: "missing" };
        expect(() => SlidesModel.apply_deck(item, { kind: "add_slide", slide: with_picture, index: 0 }, NOW)).toThrow(/add_asset/);
    });

    it("keeps a picture a slide shows", () => {
        let item = deck("d", "Deck", []);
        item = SlidesModel.apply_deck(item, { kind: "add_asset", asset: { id: "pic", name: "Pic", mime: "image/png", width: 1, height: 1, bytes: 10, added_at: "" } }, NOW);
        item = SlidesModel.apply_deck(item, { kind: "add_slide", slide: { ...slide("s", "S"), image: "pic" }, index: 0 }, NOW);
        expect(() => SlidesModel.apply_deck(item, { kind: "remove_asset", asset_id: "pic" }, NOW)).toThrow(/still shows/);
    });

    it("limits the deck's CSS and never leaves a title empty", () => {
        const item = deck("d", "Deck", []);
        expect(() => SlidesModel.apply_deck(item, { kind: "set_theme", css: "x".repeat(SlidesModel.CSS_MAX + 1) }, NOW)).toThrow(SlidesError);
        expect(SlidesModel.apply_deck(item, { kind: "rename_deck", title: "   " }, NOW).title).toBe("Untitled deck");
    });
});

describe("SlidesModel.apply_library", () => {
    it("moves a deck into a group at a place, and out again", () => {
        let library = library_with(["a", "b", "c"]);
        library = SlidesModel.apply_library(library, { kind: "create_group", group: group("g", "Talks") }, NOW);
        library = SlidesModel.apply_library(library, { kind: "move_deck", deck_id: "c", group_id: "g", index: null }, NOW);
        library = SlidesModel.apply_library(library, { kind: "move_deck", deck_id: "a", group_id: "g", index: 0 }, NOW);
        const in_group = library.list_entries.filter((entry) => entry.group_id === "g").map((entry) => entry.id);
        expect(in_group).toEqual(["a", "c"]);
        library = SlidesModel.apply_library(library, { kind: "move_deck", deck_id: "a", group_id: null, index: 0 }, NOW);
        expect(library.list_entries.filter((entry) => entry.group_id === null).map((entry) => entry.id)).toEqual(["a", "b"]);
    });

    it("keeps a deleted group's decks in the list, outside any group", () => {
        let library = library_with(["a"]);
        library = SlidesModel.apply_library(library, { kind: "create_group", group: group("g", "Talks") }, NOW);
        library = SlidesModel.apply_library(library, { kind: "move_deck", deck_id: "a", group_id: "g", index: null }, NOW);
        library = SlidesModel.apply_library(library, { kind: "delete_group", group_id: "g" }, NOW);
        expect(library.list_groups).toEqual([]);
        expect(SlidesModel.entry(library, "a").group_id).toBeNull();
    });

    it("archives a deck without deleting it, and restores it", () => {
        let library = library_with(["a"]);
        library = SlidesModel.apply_library(library, { kind: "archive_deck", deck_id: "a" }, NOW);
        expect(SlidesModel.entry(library, "a").archived_at).toBe(NOW.toISOString());
        expect(library.list_entries).toHaveLength(1);
        library = SlidesModel.apply_library(library, { kind: "restore_deck", deck_id: "a" }, NOW);
        expect(SlidesModel.entry(library, "a").archived_at).toBeNull();
    });

    it("restores a deck whose group went to no group", () => {
        let library = library_with(["a"]);
        library = SlidesModel.apply_library(library, { kind: "create_group", group: group("g", "Talks") }, NOW);
        library = SlidesModel.apply_library(library, { kind: "move_deck", deck_id: "a", group_id: "g", index: null }, NOW);
        library = SlidesModel.apply_library(library, { kind: "archive_deck", deck_id: "a" }, NOW);
        library = SlidesModel.apply_library(library, { kind: "delete_group", group_id: "g" }, NOW);
        library = SlidesModel.apply_library(library, { kind: "restore_deck", deck_id: "a" }, NOW);
        expect(SlidesModel.entry(library, "a").group_id).toBeNull();
    });

    it("refuses an empty group name, an unknown group and an unknown deck", () => {
        const library = library_with(["a"]);
        expect(() => SlidesModel.apply_library(library, { kind: "create_group", group: group("g", "  ") }, NOW)).toThrow(SlidesError);
        expect(() => SlidesModel.apply_library(library, { kind: "move_deck", deck_id: "a", group_id: "nope", index: null }, NOW)).toThrow(SlidesError);
        expect(() => SlidesModel.apply_library(library, { kind: "archive_deck", deck_id: "nope" }, NOW)).toThrow(SlidesError);
    });
});
