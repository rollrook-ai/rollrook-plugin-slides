import { events } from "@rollrook-ai/sdk";
import type { PluginMessage } from "@rollrook-ai/sdk";
import type { Deck, DeckAsset, Library } from "./deck-model.js";
import { SlidesModel } from "./deck-model.js";
import { SlidesError } from "./slides-error.js";
import type { StoreCommand } from "./slides-sync.js";
import { SlidesSync } from "./slides-sync.js";

/** A command sent to the background view and not yet confirmed. */
export interface PendingCommand {
    op_id: string;
    command: StoreCommand;
}

/**
 * A view's copy of the library and of the deck it has open. A change to
 * the list or to the open deck shows at once and is sent to the background
 * view; each state it announces is taken, with the changes it has not
 * confirmed yet replayed on top, and a change it refuses is dropped and
 * reported. Making, copying and deleting a deck wait for the background
 * view. The open deck comes whole with each change the background view
 * announces, or from its file when it is too large to send; a deck read or
 * sent is taken only when it is newer than the one shown, so the view never
 * waits on the background view's work. The open deck's pictures are read
 * from their files once.
 */
export class SlidesClient {
    private confirmed_library: Library = SlidesModel.empty_library();
    private shown_library: Library = SlidesModel.empty_library();
    private confirmed_deck: Deck | undefined = undefined;
    private shown_deck: Deck | undefined = undefined;
    private list_pending: PendingCommand[] = [];
    private readonly map_assets = new Map<string, string>();
    private has_library = false;
    private wanted_deck_id: string | undefined = undefined;
    private is_refreshing = false;
    private is_refresh_again = false;
    private refresh_op_id: string | null = null;
    private readonly set_reading_assets = new Set<string>();
    private readonly set_listeners = new Set<() => void>();
    private readonly on_refused: (message: string) => void;

    /**
     * @param on_refused - called with the reason when the background view refuses a change
     */
    constructor(on_refused: (message: string) => void) {
        this.on_refused = on_refused;
    }

    /** Read the library and follow the background view. */
    async start(): Promise<void> {
        events.on("message", (message: PluginMessage) => this.receive(message));
        const stored = await SlidesSync.read_library().catch((err: unknown) => {
            console.error(err);
            return undefined;
        });
        if (stored !== undefined && stored.revision >= this.confirmed_library.revision) {
            this.confirmed_library = stored;
            this.has_library = true;
            this.rebase();
        }
        await SlidesSync.send({ type: "hello" });
    }

    /** The library as the view shows it, unconfirmed changes included. */
    get library(): Library {
        return this.shown_library;
    }

    /** The open deck as the view shows it, or undefined. */
    get deck(): Deck | undefined {
        return this.shown_deck;
    }

    /** Whether the library has arrived. */
    get is_ready(): boolean {
        return this.has_library;
    }

    /** The open deck's pictures' data URLs, by asset id. */
    get assets(): ReadonlyMap<string, string> {
        return this.map_assets;
    }

    /**
     * @param listener - called after every change
     * @returns a function that removes it
     */
    listen(listener: () => void): () => void {
        this.set_listeners.add(listener);
        return () => this.set_listeners.delete(listener);
    }

    /**
     * Open a deck, reading its file; its pictures follow as they are read.
     *
     * @param deck_id - the deck's id, or undefined to close the open one
     */
    async open(deck_id: string | undefined): Promise<void> {
        this.wanted_deck_id = deck_id;
        if (this.confirmed_deck?.id !== deck_id) {
            this.confirmed_deck = undefined;
            this.map_assets.clear();
            this.rebase();
        }
        if (deck_id === undefined) {
            return;
        }
        const deck = await SlidesSync.read_deck(deck_id);
        if (deck !== undefined) {
            this.take(deck);
        }
    }

    /**
     * Make a change: a change to the list or the open deck is shown at once; every change is then kept by the background view.
     *
     * @param command - the change
     * @throws SlidesError when the change cannot be made
     */
    send(command: StoreCommand): void {
        const op_id = SlidesModel.new_id("op");
        if (command.kind === "library") {
            this.shown_library = SlidesModel.apply_library(this.shown_library, command.op, new Date());
        } else if (command.kind === "deck" && this.shown_deck?.id === command.deck_id) {
            this.shown_deck = SlidesModel.apply_deck(this.shown_deck, command.op, new Date());
        }
        this.list_pending.push({ op_id, command });
        this.notify();
        SlidesSync.send({ type: "command", op_id, command }).catch((err: unknown) => {
            this.drop(op_id);
            this.on_refused(err instanceof Error ? err.message : String(err));
        });
    }

    /**
     * Keep a picture the user added: its file is written here, and its entry sent with the deck change.
     *
     * @param deck_id - the deck's id
     * @param asset - the picture's entry
     * @param data_url - the picture
     */
    async add_asset(deck_id: string, asset: DeckAsset, data_url: string): Promise<void> {
        await SlidesSync.write_asset(deck_id, asset.id, data_url);
        if (this.shown_deck?.id === deck_id) {
            this.map_assets.set(asset.id, data_url);
        }
        this.send({ kind: "deck", deck_id, op: { kind: "add_asset", asset } });
    }

    /**
     * Show a deck read or announced, when it is the open one and newer than the one shown.
     *
     * @param deck - the deck
     * @returns whether it was taken and shown
     */
    private take(deck: Deck): boolean {
        if (deck.id !== this.wanted_deck_id) {
            return false;
        }
        if (this.confirmed_deck?.id === deck.id && deck.revision <= this.confirmed_deck.revision) {
            return false;
        }
        this.confirmed_deck = deck;
        this.rebase();
        this.read_assets(deck).catch((err: unknown) => console.error(err));
        return true;
    }

    /** Read the open deck's file again, one read at a time, once more when a change came during one. */
    private async refresh(): Promise<void> {
        if (this.is_refreshing) {
            this.is_refresh_again = true;
            return;
        }
        this.is_refreshing = true;
        try {
            do {
                this.is_refresh_again = false;
                const op_id = this.refresh_op_id;
                const deck_id = this.wanted_deck_id;
                const deck = deck_id === undefined ? undefined : await SlidesSync.read_deck(deck_id);
                this.confirm(op_id);
                if (deck === undefined || !this.take(deck)) {
                    this.rebase();
                }
            } while (this.is_refresh_again);
        } finally {
            this.is_refreshing = false;
        }
    }

    private async read_assets(deck: Deck): Promise<void> {
        const list_missing = deck.list_assets.filter((asset: DeckAsset) => !this.map_assets.has(asset.id) && !this.set_reading_assets.has(asset.id));
        if (list_missing.length === 0) {
            return;
        }
        for (const asset of list_missing) {
            this.set_reading_assets.add(asset.id);
        }
        const list_read = await Promise.all(list_missing.map(async (asset: DeckAsset) => {
            try {
                return await SlidesSync.read_asset(deck.id, asset.id);
            } catch (err: unknown) {
                console.error(err);
                return undefined;
            } finally {
                this.set_reading_assets.delete(asset.id);
            }
        }));
        if (this.wanted_deck_id !== deck.id) {
            return;
        }
        list_missing.forEach((asset: DeckAsset, index: number) => {
            const data_url = list_read[index];
            if (data_url !== undefined) {
                this.map_assets.set(asset.id, data_url);
            }
        });
        this.notify();
    }

    private receive(message: PluginMessage): void {
        const sync = SlidesSync.receive(message);
        if (sync === undefined) {
            return;
        }
        switch (sync.type) {
            case "library":
                if (sync.library.revision < this.confirmed_library.revision) {
                    return;
                }
                this.confirmed_library = sync.library;
                this.has_library = true;
                this.confirm(sync.applied_op_id);
                if (this.confirmed_deck !== undefined && !sync.library.list_entries.some((entry) => entry.id === this.confirmed_deck?.id)) {
                    this.confirmed_deck = undefined;
                }
                this.rebase();
                break;
            case "deck":
                if (sync.deck !== null) {
                    this.confirm(sync.applied_op_id);
                    if (!this.take(sync.deck)) {
                        this.rebase();
                    }
                } else if (this.wanted_deck_id === sync.deck_id && (this.confirmed_deck === undefined || sync.revision > this.confirmed_deck.revision)) {
                    this.refresh_op_id = sync.applied_op_id;
                    this.refresh().catch((err: unknown) => console.error(err));
                } else {
                    this.confirm(sync.applied_op_id);
                    this.rebase();
                }
                break;
            case "deck_removed":
                if (this.wanted_deck_id === sync.deck_id) {
                    this.confirmed_deck = undefined;
                    this.map_assets.clear();
                    this.rebase();
                }
                break;
            case "refused": {
                const is_mine = this.list_pending.some((pending: PendingCommand) => pending.op_id === sync.op_id);
                if (is_mine) {
                    this.drop(sync.op_id);
                    this.on_refused(sync.message);
                }
                break;
            }
            default:
                break;
        }
    }

    private confirm(op_id: string | null): void {
        if (op_id === null) {
            return;
        }
        const index = this.list_pending.findIndex((pending: PendingCommand) => pending.op_id === op_id);
        if (index !== -1) {
            this.list_pending = this.list_pending.slice(index + 1);
        }
    }

    private drop(op_id: string): void {
        this.list_pending = this.list_pending.filter((pending: PendingCommand) => pending.op_id !== op_id);
        this.rebase();
    }

    private rebase(): void {
        let library = this.confirmed_library;
        let deck = this.confirmed_deck;
        const list_kept: PendingCommand[] = [];
        for (const pending of this.list_pending) {
            const command = pending.command;
            try {
                if (command.kind === "library") {
                    library = SlidesModel.apply_library(library, command.op, new Date());
                } else if (command.kind === "deck" && deck !== undefined && deck.id === command.deck_id) {
                    deck = SlidesModel.apply_deck(deck, command.op, new Date());
                }
                list_kept.push(pending);
            } catch (err: unknown) {
                if (!(err instanceof SlidesError)) {
                    throw err;
                }
            }
        }
        this.list_pending = list_kept;
        this.shown_library = { ...library, revision: this.confirmed_library.revision };
        this.shown_deck = deck === undefined || this.confirmed_deck === undefined ? deck : { ...deck, revision: this.confirmed_deck.revision };
        this.notify();
    }

    private notify(): void {
        for (const listener of [...this.set_listeners]) {
            listener();
        }
    }
}
