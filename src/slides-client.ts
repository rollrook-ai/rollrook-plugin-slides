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
 * view. The open deck's pictures are read from their files once.
 */
export class SlidesClient {
    private confirmed_library: Library = SlidesModel.empty_library();
    private shown_library: Library = SlidesModel.empty_library();
    private confirmed_deck: Deck | undefined = undefined;
    private shown_deck: Deck | undefined = undefined;
    private list_pending: PendingCommand[] = [];
    private readonly map_assets = new Map<string, string>();
    private has_library = false;
    private deck_read = 0;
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
     * Open a deck, reading its file and its pictures.
     *
     * @param deck_id - the deck's id, or undefined to close the open one
     */
    async open(deck_id: string | undefined): Promise<void> {
        const read = ++this.deck_read;
        if (deck_id === undefined) {
            this.confirmed_deck = undefined;
            this.map_assets.clear();
            this.rebase();
            return;
        }
        const deck = await SlidesSync.read_deck(deck_id);
        if (read !== this.deck_read) {
            return;
        }
        if (this.confirmed_deck?.id !== deck_id) {
            this.map_assets.clear();
        }
        this.confirmed_deck = deck;
        if (deck !== undefined) {
            await this.read_assets(deck);
        }
        if (read === this.deck_read) {
            this.rebase();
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

    private async refresh(deck_id: string, op_id: string | null): Promise<void> {
        const read = ++this.deck_read;
        const deck = await SlidesSync.read_deck(deck_id);
        if (deck !== undefined) {
            await this.read_assets(deck);
        }
        if (read !== this.deck_read || this.confirmed_deck?.id !== deck_id) {
            return;
        }
        this.confirmed_deck = deck;
        this.confirm(op_id);
        this.rebase();
    }

    private async read_assets(deck: Deck): Promise<void> {
        for (const asset of deck.list_assets) {
            if (!this.map_assets.has(asset.id)) {
                const data_url = await SlidesSync.read_asset(deck.id, asset.id).catch((err: unknown) => {
                    console.error(err);
                    return undefined;
                });
                if (data_url !== undefined) {
                    this.map_assets.set(asset.id, data_url);
                }
            }
        }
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
                if (this.confirmed_deck?.id === sync.deck_id && sync.revision > this.confirmed_deck.revision) {
                    this.refresh(sync.deck_id, sync.applied_op_id).catch((err: unknown) => console.error(err));
                } else {
                    this.confirm(sync.applied_op_id);
                    this.rebase();
                }
                break;
            case "deck_removed":
                if (this.confirmed_deck?.id === sync.deck_id) {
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
