import { InvalidParamsError } from "@rollrook-ai/sdk";
import type { JsonObject, ToolResult } from "@rollrook-ai/sdk";
import { describe, expect, it } from "vitest";
import manifest from "../rollrook-plugin.json";
import { SlidesTools } from "../src/slides-tools.js";
import { MemoryRepository, deck, slide } from "./fixtures.js";

function tools_with(repository: MemoryRepository): (name: string, input: JsonObject) => Promise<ToolResult> {
    const tools = new SlidesTools(repository);
    return (name: string, input: JsonObject) => tools.run(name, input);
}

async function undo(run: (name: string, input: JsonObject) => Promise<ToolResult>, result: ToolResult): Promise<ToolResult> {
    if (result.undo === undefined) {
        throw new Error("the result has no undo");
    }
    return run(result.undo.tool, result.undo.input);
}

describe("SlidesTools and the manifest", () => {
    it("declares every tool it answers, and asks before the ones it previews", () => {
        const list_declared = manifest.contributes.raven.tools.map((tool) => tool.name);
        expect([...list_declared].sort()).toEqual([...SlidesTools.LIST_TOOLS].sort());
        const list_confirmed = manifest.contributes.raven.tools.filter((tool) => "confirm" in tool && tool.confirm === true).map((tool) => tool.name);
        expect(list_confirmed.sort()).toEqual([...SlidesTools.LIST_CONFIRMED_TOOLS].sort());
    });

    it("undoes only with tools it has", () => {
        for (const name of ["delete_deck", "rename_deck", "set_theme", "restore_deck", "archive_deck", "delete_slide", "update_slide", "move_slide", "add_slide", "remove_asset", "delete_group", "rename_group", "create_group", "move_deck"]) {
            expect(SlidesTools.LIST_TOOLS).toContain(name);
        }
    });
});

describe("create_deck", () => {
    it("makes a deck from an outline in a group, offers to open it, and undoes by deleting it", async () => {
        const repository = new MemoryRepository();
        const run = tools_with(repository);
        await run("create_group", { name: "Talks" });
        const result = await run("create_deck", {
            title: "Launch",
            group: "talks",
            accent: "jade",
            slides: [
                { layout: "title", title: "Launch", subtitle: "Q1" },
                { layout: "chart", title: "Growth", chart: { kind: "line", labels: ["Jan", "Feb"], series: [{ name: "Users", values: [1, 2] }], highlight: "Feb" } },
                { html: "<div>Custom</div>" },
            ],
        });
        const deck_id = String(result["deck_id"]);
        const made = await repository.deck(deck_id);
        expect(made.list_slides.map((each) => each.layout)).toEqual(["title", "chart", "custom"]);
        expect(made.list_slides[1]?.chart?.highlight).toBe(1);
        expect(made.theme.accent).toBe("jade");
        expect(repository.entry(deck_id).group_id).toBe(repository.current.list_groups[0]?.id);
        expect(result.open).toEqual({ state: { deck_id, slide_id: made.list_slides[0]?.id } });
        await undo(run, result);
        expect(repository.current.list_entries).toHaveLength(0);
    });

    it("refuses a chart whose series does not match its labels", async () => {
        const run = tools_with(new MemoryRepository());
        await expect(run("create_deck", { title: "T", slides: [{ layout: "chart", chart: { labels: ["a", "b"], series: [{ values: [1] }] } }] })).rejects.toThrow(InvalidParamsError);
    });

    it("refuses fields that are too long or of the wrong kind", async () => {
        const run = tools_with(new MemoryRepository());
        await expect(run("create_deck", { title: "T", slides: [{ title: "x".repeat(500) }] })).rejects.toThrow(/longer/);
        await expect(run("create_deck", { title: "T", slides: [{ layout: "slideshow" }] })).rejects.toThrow(/one of/);
        await expect(run("create_deck", { title: "T", slides: [{ bullets: "one" }] })).rejects.toThrow(/list of text/);
    });
});

describe("slides", () => {
    it("updates the fields given, keeps the rest, and undoes to what was there", async () => {
        const repository = new MemoryRepository([deck("d", "Deck", [{ ...slide("a", "Old"), list_bullets: ["one"], notes: "note" }])]);
        const run = tools_with(repository);
        const result = await run("update_slide", { deck: "Deck", slide: 1, title: "New", bullets: ["two", "three"] });
        let changed = (await repository.deck("d")).list_slides[0];
        expect(changed?.title).toBe("New");
        expect(changed?.list_bullets).toEqual(["two", "three"]);
        expect(changed?.notes).toBe("note");
        await undo(run, result);
        changed = (await repository.deck("d")).list_slides[0];
        expect(changed?.title).toBe("Old");
        expect(changed?.list_bullets).toEqual(["one"]);
    });

    it("brings a deleted slide back at its place, with its id", async () => {
        const repository = new MemoryRepository([deck("d", "Deck", [slide("a", "A"), slide("b", "B"), slide("c", "C")])]);
        const run = tools_with(repository);
        const result = await run("delete_slide", { deck: "d", slide: "b" });
        expect((await repository.deck("d")).list_slides.map((each) => each.id)).toEqual(["a", "c"]);
        await undo(run, result);
        const list_slides = (await repository.deck("d")).list_slides;
        expect(list_slides.map((each) => each.id)).toEqual(["a", "b", "c"]);
        expect(list_slides[1]?.title).toBe("B");
    });

    it("moves a slide and moves it back", async () => {
        const repository = new MemoryRepository([deck("d", "Deck", [slide("a", "A"), slide("b", "B"), slide("c", "C")])]);
        const run = tools_with(repository);
        const result = await run("move_slide", { deck: "d", slide: "a", position: 3 });
        expect((await repository.deck("d")).list_slides.map((each) => each.id)).toEqual(["b", "c", "a"]);
        await undo(run, result);
        expect((await repository.deck("d")).list_slides.map((each) => each.id)).toEqual(["a", "b", "c"]);
    });

    it("reads the slide the page shows", async () => {
        const repository = new MemoryRepository([deck("d", "Deck", [slide("a", "A"), slide("b", "B")])]);
        repository.shown_slide = { deck_id: "d", slide_id: "b", slide_index: 1, is_presenting: true, shown_at: "" };
        const result = await tools_with(repository)("current_slide", {});
        expect(result["shown"]).toMatchObject({ deck_id: "d", number: 2, is_presenting: true });
        expect(result["slide"]).toMatchObject({ id: "b", title: "B" });
    });

    it("cuts long markup in an outline and gives it whole for one slide", async () => {
        const repository = new MemoryRepository([deck("d", "Deck", [{ ...slide("a", "A"), layout: "custom", html: "x".repeat(1000) }])]);
        const run = tools_with(repository);
        const outline = await run("read_deck", { deck: "d" });
        expect(JSON.stringify(outline).length).toBeLessThan(1000);
        const whole = await run("read_slide", { deck: "d", slide: "a" });
        expect(JSON.stringify(whole)).toContain("x".repeat(1000));
    });

    it("names the deck when two share a title", async () => {
        const run = tools_with(new MemoryRepository([deck("d1", "Same", []), deck("d2", "Same", [])]));
        await expect(run("read_deck", { deck: "same" })).rejects.toThrow(/its id/);
    });
});

describe("pictures", () => {
    it("keeps an SVG picture in its own file and gives the id slides take", async () => {
        const repository = new MemoryRepository([deck("d", "Deck", [])]);
        const run = tools_with(repository);
        const result = await run("add_asset", { deck: "d", name: "Dot", svg: "<svg viewBox=\"0 0 40 20\"><circle cx=\"10\" cy=\"10\" r=\"5\"/></svg>" });
        const asset_id = String(result["asset_id"]);
        expect(repository.map_assets.get(`d/${asset_id}`)).toMatch(/^data:image\/svg\+xml/);
        expect((await repository.deck("d")).list_assets[0]).toMatchObject({ id: asset_id, width: 40, height: 20 });
        await run("add_slide", { deck: "d", slide: { layout: "image", image: asset_id } });
        await expect(run("remove_asset", { deck: "d", asset: asset_id })).rejects.toThrow(/still shows/);
    });

    it("refuses what is not a picture", async () => {
        const run = tools_with(new MemoryRepository([deck("d", "Deck", [])]));
        await expect(run("add_asset", { deck: "d", name: "Page", data_url: "data:text/html,<script>1</script>" })).rejects.toThrow(/PNG/);
        await expect(run("add_asset", { deck: "d", name: "Page", svg: "<html></html>" })).rejects.toThrow(/SVG/);
    });
});

describe("groups and History", () => {
    it("moves a deck into a group and undoes it to where it was", async () => {
        const repository = new MemoryRepository([deck("a", "A", []), deck("b", "B", [])]);
        const run = tools_with(repository);
        const group = await run("create_group", { name: "Talks" });
        const result = await run("move_deck", { deck: "B", group: "Talks" });
        expect(repository.entry("b").group_id).toBe(group["group_id"]);
        await undo(run, result);
        expect(repository.entry("b").group_id).toBeNull();
        expect(repository.current.list_entries.map((entry) => entry.id)).toEqual(["a", "b"]);
    });

    it("lists groups, renames one, and deleting it keeps its decks and undoes whole", async () => {
        const repository = new MemoryRepository([deck("a", "A", [])]);
        const run = tools_with(repository);
        await run("create_group", { name: "Talks", decks: ["A"] });
        await run("rename_group", { group: "Talks", name: "Conference" });
        expect((await run("list_groups", {}))["groups"]).toMatchObject([{ name: "Conference", deck_count: 1 }]);
        const result = await run("delete_group", { group: "Conference" });
        expect(repository.current.list_groups).toEqual([]);
        expect(repository.entry("a").group_id).toBeNull();
        await undo(run, result);
        expect(repository.current.list_groups[0]?.name).toBe("Conference");
        expect(repository.entry("a").group_id).toBe(repository.current.list_groups[0]?.id);
    });

    it("archives into History, lists it there, and restores", async () => {
        const repository = new MemoryRepository([deck("a", "A", []), deck("b", "B", [])]);
        const run = tools_with(repository);
        const result = await run("archive_deck", { deck: "A" });
        expect((await run("list_decks", {}))["decks"]).toMatchObject([{ id: "b" }]);
        expect((await run("list_archived", {}))["decks"]).toMatchObject([{ id: "a" }]);
        expect(repository.map_decks.has("a")).toBe(true);
        await undo(run, result);
        expect((await run("list_archived", {}))["decks"]).toEqual([]);
    });

    it("previews a deletion for good", async () => {
        const tools = new SlidesTools(new MemoryRepository([deck("a", "Plan", [slide("s", "S")])]));
        expect((await tools.preview("delete_deck", { deck: "Plan" })).summary).toBe("Delete the deck “Plan” and its 1 slide for good.");
    });
});
