import { files } from "@rollrook-ai/sdk";
import { MockHost } from "@rollrook-ai/sdk/mock";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import manifest from "../rollrook-plugin.json";
import type { Deck } from "../src/deck-model.js";
import { SlidesModel } from "../src/deck-model.js";
import { SlidesClient } from "../src/slides-client.js";
import type { SyncMessage } from "../src/slides-sync.js";
import { SlidesSync } from "../src/slides-sync.js";
import { DeckEditor } from "../src/ui/deck-editor.js";
import { SlidesBoard } from "../src/ui/slides-board.js";
import { NOW, deck, slide } from "./fixtures.js";

function announce(message: SyncMessage): void {
    window.__rollrookEvent?.("message", { fromViewId: "worker", fromInstanceId: "worker@background", message: JSON.parse(JSON.stringify(message)) });
}

function announce_deck(item: Deck): void {
    announce({ type: "deck", deck_id: item.id, revision: item.revision, applied_op_id: null, deck: item });
}

async function settle(): Promise<void> {
    for (let index = 0; index < 5; index += 1) {
        await new Promise((resolve) => setTimeout(resolve, 0));
    }
}

declare global {
    interface Window {
        __rollrookEvent?: (name: string, payload: unknown) => void;
    }
}

describe("the page as the assistant changes the deck it shows", () => {
    let host: MockHost | undefined;
    let first: Deck;

    beforeEach(async () => {
        localStorage.clear();
        document.body.innerHTML = "";
        host = MockHost.install({ manifest: { ...manifest, views: manifest.views.filter((view) => view.slot !== "background") }, view_id: "page", show_toolbar: false });
        first = { ...deck("d", "Deck", [slide("a", "A"), slide("b", "B")]), revision: 1 };
        await SlidesSync.write_deck(first);
        const library = SlidesModel.apply_library(SlidesModel.empty_library(), { kind: "put_entry", entry: SlidesModel.entry_of(first, undefined) }, NOW);
        await SlidesSync.write_library(library);
    });

    afterEach(() => {
        host?.uninstall();
        vi.restoreAllMocks();
    });

    it("shows notes the assistant writes on the shown slide and sends nothing back", async () => {
        const board = new SlidesBoard();
        const editor_host = document.createElement("main");
        document.body.append(editor_host);
        const editor = new DeckEditor(board, editor_host, () => undefined);
        board.listen(() => editor.render());
        await board.start();
        const send = vi.spyOn(SlidesSync, "send");
        let revision = first.revision;
        for (const notes of ["First notes", "Second notes", ""]) {
            revision += 1;
            const changed = SlidesModel.apply_deck(first, { kind: "set_notes", slide_id: "a", notes }, NOW);
            announce_deck({ ...changed, revision });
            await settle();
            expect(editor_host.querySelector<HTMLTextAreaElement>(".notes-input")?.value).toBe(notes);
        }
        expect(send.mock.calls.filter(([message]) => message.type === "command")).toEqual([]);
    });

    it("sends what the user types as the slide's notes alone", async () => {
        const board = new SlidesBoard();
        const editor_host = document.createElement("main");
        document.body.append(editor_host);
        const editor = new DeckEditor(board, editor_host, () => undefined);
        board.listen(() => editor.render());
        await board.start();
        const send = vi.spyOn(SlidesSync, "send");
        const notes = editor_host.querySelector<HTMLTextAreaElement>(".notes-input");
        if (notes === null) {
            throw new Error("no notes field");
        }
        notes.value = "Typed";
        notes.dispatchEvent(new Event("input"));
        notes.dispatchEvent(new Event("blur"));
        const list_commands = send.mock.calls.map(([message]) => message).filter((message) => message.type === "command");
        expect(list_commands.map((message) => message.type === "command" ? message.command : undefined)).toEqual([
            { kind: "deck", deck_id: "d", op: { kind: "set_notes", slide_id: "a", notes: "Typed" } },
        ]);
    });

    it("takes each deck as it is announced, without waiting on a read, and never an older one", async () => {
        const client = new SlidesClient(() => undefined);
        await client.start();
        await client.open("d");
        const read = vi.spyOn(files, "read");
        let latest = first;
        for (let index = 0; index < 5; index += 1) {
            latest = SlidesModel.apply_deck(latest, { kind: "add_slide", slide: slide(`n${index}`, `N${index}`), index: latest.list_slides.length }, NOW);
            announce_deck(latest);
            expect(client.deck?.list_slides).toHaveLength(latest.list_slides.length);
        }
        announce_deck(first);
        expect(client.deck?.revision).toBe(latest.revision);
        expect(read).not.toHaveBeenCalled();
    });

    it("reads a deck too large to announce once per burst of changes and shows the newest", async () => {
        const client = new SlidesClient(() => undefined);
        await client.start();
        await client.open("d");
        const read = vi.spyOn(SlidesSync, "read_deck");
        let latest = first;
        const list_revisions: number[] = [];
        for (let index = 0; index < 4; index += 1) {
            latest = SlidesModel.apply_deck(latest, { kind: "add_slide", slide: slide(`n${index}`, `N${index}`), index: latest.list_slides.length }, NOW);
            list_revisions.push(latest.revision);
        }
        await SlidesSync.write_deck(latest);
        for (const revision of list_revisions) {
            announce({ type: "deck", deck_id: "d", revision, applied_op_id: null, deck: null });
        }
        await settle();
        expect(client.deck?.revision).toBe(latest.revision);
        expect(read.mock.calls.length).toBeLessThanOrEqual(2);
    });
});
