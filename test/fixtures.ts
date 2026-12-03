import type { Deck, DeckEntry, Library, Slide } from "../src/deck-model.js";
import { SlidesModel } from "../src/deck-model.js";
import type { CommandResult, SlidesRepository } from "../src/slides-store.js";
import type { ShownSlide, StoreCommand } from "../src/slides-sync.js";

/** The moment every test runs at. */
export const NOW = new Date("2026-12-03T10:00:00Z");

/**
 * @param id - the slide's id
 * @param title - its title
 * @returns a bullets slide
 */
export function slide(id: string, title: string): Slide {
    return { ...SlidesModel.blank_slide("bullets"), id, title };
}

/**
 * @param id - the deck's id
 * @param title - its title
 * @param list_slides - its slides
 * @returns a deck
 */
export function deck(id: string, title: string, list_slides: Slide[]): Deck {
    return { ...SlidesModel.empty_deck(title, NOW), id, list_slides };
}

/** The store, in memory: commands apply as the background view applies them, without files. */
export class MemoryRepository implements SlidesRepository {
    current: Library = SlidesModel.empty_library();
    readonly map_decks = new Map<string, Deck>();
    readonly map_assets = new Map<string, string>();
    readonly list_commands: StoreCommand[] = [];
    shown_slide: ShownSlide | undefined = undefined;

    /**
     * @param list_decks - decks to start with, outside any group
     */
    constructor(list_decks: Deck[] = []) {
        for (const item of [...list_decks].reverse()) {
            this.map_decks.set(item.id, item);
            this.current = SlidesModel.apply_library(this.current, { kind: "put_entry", entry: SlidesModel.entry_of(item, undefined) }, NOW);
        }
    }

    library(): Library {
        return this.current;
    }

    async deck(deck_id: string): Promise<Deck> {
        const found = this.map_decks.get(deck_id);
        if (found === undefined) {
            throw new Error(`no deck ${deck_id}`);
        }
        return found;
    }

    async run(command: StoreCommand): Promise<CommandResult> {
        this.list_commands.push(command);
        switch (command.kind) {
            case "library":
                this.current = SlidesModel.apply_library(this.current, command.op, NOW);
                return { library: this.current, deck: undefined };
            case "deck": {
                const next = SlidesModel.apply_deck(await this.deck(command.deck_id), command.op, NOW);
                return this.keep(next, undefined);
            }
            case "create_deck":
                return this.keep(command.deck, command.group_id);
            case "duplicate_deck": {
                const source = await this.deck(command.deck_id);
                return this.keep({ ...structuredClone(source), id: command.new_deck_id }, null);
            }
            case "delete_deck":
                this.current = SlidesModel.apply_library(this.current, { kind: "remove_deck", deck_id: command.deck_id }, NOW);
                this.map_decks.delete(command.deck_id);
                return { library: this.current, deck: undefined };
        }
    }

    async write_asset(deck_id: string, asset_id: string, data_url: string): Promise<void> {
        this.map_assets.set(`${deck_id}/${asset_id}`, data_url);
    }

    async shown(): Promise<ShownSlide | undefined> {
        return this.shown_slide;
    }

    now(): Date {
        return NOW;
    }

    /**
     * @param deck_id - a deck's id
     * @returns its entry
     */
    entry(deck_id: string): DeckEntry {
        return SlidesModel.entry(this.current, deck_id);
    }

    private keep(next: Deck, group_id: string | null | undefined): CommandResult {
        const previous = this.current.list_entries.find((candidate: DeckEntry) => candidate.id === next.id);
        this.map_decks.set(next.id, next);
        this.current = SlidesModel.apply_library(this.current, { kind: "put_entry", entry: SlidesModel.entry_of(next, previous, group_id ?? null) }, NOW);
        return { library: this.current, deck: next };
    }
}
