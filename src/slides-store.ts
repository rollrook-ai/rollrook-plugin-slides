import { events } from "@rollrook-ai/sdk";
import type { PluginMessage } from "@rollrook-ai/sdk";
import type { Deck, DeckEntry, Library } from "./deck-model.js";
import { SlidesModel } from "./deck-model.js";
import { SlidesError } from "./slides-error.js";
import type { ShownSlide, StoreCommand } from "./slides-sync.js";
import { SlidesSync } from "./slides-sync.js";

/** What a command changed. */
export interface CommandResult {
    library: Library;
    /** The deck the command changed or made; undefined when it changed none or deleted it. */
    deck: Deck | undefined;
}

/** What a new user starts with: the library, its decks, and their pictures' data URLs by `<deck>/<asset>`. */
export interface SlidesSeed {
    library: Library;
    list_decks: Deck[];
    map_assets: Map<string, string>;
}

/** What the tools read and change: the background view's store. */
export interface SlidesRepository {
    /** The library as it is. */
    library(): Library;
    /**
     * @param deck_id - a deck's id
     * @returns the deck
     * @throws SlidesError when there is no such deck
     */
    deck(deck_id: string): Promise<Deck>;
    /** Run a command, keep what it changed and tell the views. */
    run(command: StoreCommand): Promise<CommandResult>;
    /** Keep a picture's data URL in its file. */
    write_asset(deck_id: string, asset_id: string, data_url: string): Promise<void>;
    /** What the page last showed, or undefined. */
    shown(): Promise<ShownSlide | undefined>;
    /** The current moment. */
    now(): Date;
}

/**
 * The background view's store: it owns `library.json` and every
 * `decks/<id>.json`, runs the commands the views and the assistant's tools
 * send one at a time, keeps each and tells the views. Each deck's entry in
 * the library is kept in step with the deck.
 */
export class SlidesStore implements SlidesRepository {
    private current: Library = SlidesModel.empty_library();
    private readonly map_decks = new Map<string, Deck>();
    private queue: Promise<unknown> = Promise.resolve();
    private readonly initial: () => SlidesSeed;

    /**
     * @param initial - what a new user starts with
     */
    constructor(initial: () => SlidesSeed = () => ({
        library: SlidesModel.empty_library(),
        list_decks: [],
        map_assets: new Map(),
    })) {
        this.initial = initial;
    }

    /** Read the library, or start one, and begin answering the views. */
    async start(): Promise<void> {
        const stored = await SlidesSync.read_library();
        if (stored === undefined) {
            const start = this.initial();
            for (const deck of start.list_decks) {
                await SlidesSync.write_deck(deck);
                this.map_decks.set(deck.id, deck);
            }
            for (const [key, data_url] of start.map_assets) {
                const [deck_id, asset_id] = key.split("/");
                if (deck_id !== undefined && asset_id !== undefined) {
                    await SlidesSync.write_asset(deck_id, asset_id, data_url);
                }
            }
            this.current = start.library;
            await SlidesSync.write_library(this.current);
        } else {
            this.current = stored;
        }
        events.on("message", (message: PluginMessage) => this.receive(message));
        await SlidesSync.send({ type: "library", library: this.current, applied_op_id: null });
    }

    /** @inheritdoc */
    library(): Library {
        return this.current;
    }

    /** @inheritdoc */
    async deck(deck_id: string): Promise<Deck> {
        const cached = this.map_decks.get(deck_id);
        if (cached !== undefined) {
            return cached;
        }
        if (!this.current.list_entries.some((entry: DeckEntry) => entry.id === deck_id)) {
            throw new SlidesError(`there is no deck ${deck_id}`);
        }
        const stored = await SlidesSync.read_deck(deck_id);
        if (stored === undefined) {
            throw new SlidesError(`the deck ${deck_id} has no file`);
        }
        this.map_decks.set(deck_id, stored);
        return stored;
    }

    /** @inheritdoc */
    run(command: StoreCommand): Promise<CommandResult> {
        return this.enqueue(command, null);
    }

    /** @inheritdoc */
    async write_asset(deck_id: string, asset_id: string, data_url: string): Promise<void> {
        await SlidesSync.write_asset(deck_id, asset_id, data_url);
    }

    /** @inheritdoc */
    shown(): Promise<ShownSlide | undefined> {
        return SlidesSync.shown();
    }

    /** @inheritdoc */
    now(): Date {
        return new Date();
    }

    private enqueue(command: StoreCommand, op_id: string | null): Promise<CommandResult> {
        const result = this.queue.then(() => this.commit(command, op_id));
        this.queue = result.catch(() => undefined);
        return result;
    }

    private async commit(command: StoreCommand, op_id: string | null): Promise<CommandResult> {
        const now = this.now();
        switch (command.kind) {
            case "library": {
                if (command.op.kind === "remove_deck" || command.op.kind === "put_entry") {
                    throw new SlidesError("a deck's entry changes with the deck");
                }
                const next = SlidesModel.apply_library(this.current, command.op, now);
                await this.keep_library(next, op_id);
                return { library: next, deck: undefined };
            }
            case "deck": {
                const deck = SlidesModel.apply_deck(await this.deck(command.deck_id), command.op, now);
                return this.keep_deck(deck, undefined, op_id);
            }
            case "create_deck": {
                if (this.current.list_entries.some((entry: DeckEntry) => entry.id === command.deck.id)) {
                    throw new SlidesError(`there is already a deck ${command.deck.id}`);
                }
                if (command.group_id !== null) {
                    SlidesModel.group(this.current, command.group_id);
                }
                return this.keep_deck(command.deck, command.group_id, op_id);
            }
            case "duplicate_deck": {
                const source = await this.deck(command.deck_id);
                const entry = SlidesModel.entry(this.current, command.deck_id);
                const copy: Deck = {
                    ...structuredClone(source),
                    id: command.new_deck_id,
                    title: SlidesModel.clean_title(`${source.title} copy`),
                    created_at: now.toISOString(),
                    updated_at: now.toISOString(),
                    revision: 0,
                };
                for (const asset of source.list_assets) {
                    const data_url = await SlidesSync.read_asset(source.id, asset.id);
                    if (data_url !== undefined) {
                        await SlidesSync.write_asset(copy.id, asset.id, data_url);
                    }
                }
                return this.keep_deck(copy, entry.group_id, op_id);
            }
            case "delete_deck": {
                const next = SlidesModel.apply_library(this.current, { kind: "remove_deck", deck_id: command.deck_id }, now);
                await SlidesSync.delete_deck(command.deck_id);
                this.map_decks.delete(command.deck_id);
                await this.keep_library(next, op_id);
                await SlidesSync.send({ type: "deck_removed", deck_id: command.deck_id });
                return { library: next, deck: undefined };
            }
        }
    }

    private async keep_deck(deck: Deck, new_group_id: string | null | undefined, op_id: string | null): Promise<CommandResult> {
        const previous = this.current.list_entries.find((entry: DeckEntry) => entry.id === deck.id);
        const entry = SlidesModel.entry_of(deck, previous, new_group_id ?? null);
        const library = SlidesModel.apply_library(this.current, { kind: "put_entry", entry }, this.now());
        const length = await SlidesSync.write_deck(deck);
        this.map_decks.set(deck.id, deck);
        await this.keep_library(library, null);
        await SlidesSync.send({
            type: "deck",
            deck_id: deck.id,
            revision: deck.revision,
            applied_op_id: op_id,
            deck: length <= SlidesSync.MESSAGE_DECK_MAX ? deck : null,
        });
        return { library, deck };
    }

    private async keep_library(library: Library, op_id: string | null): Promise<void> {
        await SlidesSync.write_library(library);
        this.current = library;
        await SlidesSync.send({ type: "library", library, applied_op_id: op_id });
    }

    private receive(message: PluginMessage): void {
        const sync = SlidesSync.receive(message);
        if (sync?.type === "hello") {
            SlidesSync.send({ type: "library", library: this.current, applied_op_id: null }).catch((err: unknown) => console.error(err));
        } else if (sync?.type === "command") {
            this.enqueue(sync.command, sync.op_id).catch((err: unknown) => {
                const text = err instanceof Error ? err.message : String(err);
                SlidesSync.send({ type: "refused", op_id: sync.op_id, message: text }).catch((send_err: unknown) => console.error(send_err));
                if (!(err instanceof SlidesError)) {
                    console.error(err);
                }
            });
        }
    }
}
