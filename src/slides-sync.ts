import { FailedError, Wire, files, plugin, storage } from "@rollrook-ai/sdk";
import type { FileEntry, JsonValue, PluginMessage } from "@rollrook-ai/sdk";
import { SlidesCodec } from "./deck-codec.js";
import type { Deck, DeckOp, Library, LibraryOp } from "./deck-model.js";
import { SlidesError } from "./slides-error.js";

/** A change the background view makes for a view or a tool, one at a time. */
export type StoreCommand =
    | { kind: "library"; op: LibraryOp }
    | { kind: "deck"; deck_id: string; op: DeckOp }
    | { kind: "create_deck"; deck: Deck; group_id: string | null }
    | { kind: "duplicate_deck"; deck_id: string; new_deck_id: string }
    | { kind: "delete_deck"; deck_id: string };

/** What the page shows, kept for the assistant's `current_slide` tool. */
export interface ShownSlide {
    deck_id: string;
    slide_id: string | null;
    /** The slide's position, from 0. */
    slide_index: number;
    is_presenting: boolean;
    /** When the page showed it, ISO 8601. */
    shown_at: string;
}

/** What the views and the background view say to one another through `plugin.broadcast`. */
export type SyncMessage =
    | { type: "hello" }
    | { type: "command"; op_id: string; command: StoreCommand }
    | { type: "library"; library: Library; applied_op_id: string | null }
    | { type: "deck"; deck_id: string; revision: number; applied_op_id: string | null; deck: Deck | null }
    | { type: "deck_removed"; deck_id: string }
    | { type: "refused"; op_id: string; message: string };

/**
 * The plugin's files and the messages between its pages. The background
 * view alone writes `library.json` and `decks/<id>.json`; views send it
 * commands and read what it announces. A picture is a file of its own,
 * `assets/<deck>/<asset>.txt` holding its data URL, written once by
 * whichever page adds it.
 */
export class SlidesSync {
    static readonly LIBRARY_PATH = "library.json";

    static readonly DECK_FOLDER = "decks";

    static readonly ASSET_FOLDER = "assets";

    /** The largest deck, in characters of JSON, a `deck` message carries whole; a larger one is read from its file. */
    static readonly MESSAGE_DECK_MAX = 400_000;

    /** The storage key of what the page shows. */
    static readonly SHOWN_KEY = "shown";

    /**
     * @returns the library, or undefined when there is no file yet
     * @throws SlidesError when the file is not a library
     */
    static async read_library(): Promise<Library | undefined> {
        const text = await SlidesSync.read_text(SlidesSync.LIBRARY_PATH);
        return text === undefined ? undefined : SlidesCodec.library(SlidesCodec.parse(text, "the library"));
    }

    /**
     * @param library - the library to keep
     */
    static async write_library(library: Library): Promise<void> {
        await files.write(SlidesSync.LIBRARY_PATH, `${JSON.stringify(library, null, 1)}\n`);
    }

    /**
     * @param deck_id - a deck's id
     * @returns the deck, or undefined when it has no file
     * @throws SlidesError when the file is not a deck
     */
    static async read_deck(deck_id: string): Promise<Deck | undefined> {
        const text = await SlidesSync.read_text(SlidesSync.deck_path(deck_id));
        return text === undefined ? undefined : SlidesCodec.deck(SlidesCodec.parse(text, "the deck"));
    }

    /**
     * @param deck - the deck to keep
     * @returns the length of the file written, in characters
     */
    static async write_deck(deck: Deck): Promise<number> {
        const text = `${JSON.stringify(deck, null, 1)}\n`;
        await files.write(SlidesSync.deck_path(deck.id), text);
        return text.length;
    }

    /**
     * Delete a deck's file and its pictures.
     *
     * @param deck_id - the deck's id
     */
    static async delete_deck(deck_id: string): Promise<void> {
        await SlidesSync.delete_quietly(SlidesSync.deck_path(deck_id));
        const folder = `${SlidesSync.ASSET_FOLDER}/${SlidesSync.safe(deck_id)}`;
        let list_entries: FileEntry[] = [];
        try {
            list_entries = await files.list(folder);
        } catch (err: unknown) {
            if (!(err instanceof FailedError)) {
                throw err;
            }
        }
        for (const entry of list_entries) {
            await SlidesSync.delete_quietly(`${folder}/${entry.name}`);
        }
        await SlidesSync.delete_quietly(folder);
    }

    /**
     * @param deck_id - the deck's id
     * @param asset_id - the picture's id
     * @returns the picture's data URL, or undefined when it has no file
     */
    static async read_asset(deck_id: string, asset_id: string): Promise<string | undefined> {
        return SlidesSync.read_text(SlidesSync.asset_path(deck_id, asset_id));
    }

    /**
     * @param deck_id - the deck's id
     * @param asset_id - the picture's id
     * @param data_url - the picture as a data URL
     */
    static async write_asset(deck_id: string, asset_id: string, data_url: string): Promise<void> {
        await files.write(SlidesSync.asset_path(deck_id, asset_id), data_url);
    }

    /**
     * @param deck_id - the deck's id
     * @param asset_id - the picture's id
     */
    static async delete_asset(deck_id: string, asset_id: string): Promise<void> {
        await SlidesSync.delete_quietly(SlidesSync.asset_path(deck_id, asset_id));
    }

    /**
     * @param message - a message to the plugin's other pages
     */
    static async send(message: SyncMessage): Promise<void> {
        await plugin.broadcast(SlidesCodec.json(message));
    }

    /**
     * @param shown - what the page shows
     */
    static async keep_shown(shown: ShownSlide): Promise<void> {
        await storage.set(SlidesSync.SHOWN_KEY, SlidesCodec.json(shown));
    }

    /**
     * @returns what the page last showed, or undefined
     */
    static async shown(): Promise<ShownSlide | undefined> {
        return SlidesSync.shown_from(await storage.get(SlidesSync.SHOWN_KEY));
    }

    /**
     * @param raw - a kept value
     * @returns what the page showed, or undefined when it is not that
     */
    static shown_from(raw: JsonValue | undefined): ShownSlide | undefined {
        if (!Wire.is_record(raw) || typeof raw["deck_id"] !== "string") {
            return undefined;
        }
        const slide_id = raw["slide_id"];
        const slide_index = raw["slide_index"];
        const shown_at = raw["shown_at"];
        return {
            deck_id: raw["deck_id"],
            slide_id: typeof slide_id === "string" ? slide_id : null,
            slide_index: typeof slide_index === "number" && Number.isInteger(slide_index) ? slide_index : 0,
            is_presenting: raw["is_presenting"] === true,
            shown_at: typeof shown_at === "string" ? shown_at : "",
        };
    }

    /**
     * Read a message from another page.
     *
     * @param received - the `message` event
     * @returns the message, or undefined when it is not one of ours or malformed
     */
    static receive(received: PluginMessage): SyncMessage | undefined {
        const raw = received.message;
        if (!Wire.is_record(raw)) {
            return undefined;
        }
        try {
            switch (raw["type"]) {
                case "hello":
                    return { type: "hello" };
                case "command":
                    return typeof raw["op_id"] === "string" ? { type: "command", op_id: raw["op_id"], command: SlidesSync.command(raw["command"]) } : undefined;
                case "library":
                    return { type: "library", library: SlidesCodec.library(raw["library"]), applied_op_id: SlidesSync.op_id(raw["applied_op_id"]) };
                case "deck":
                    return typeof raw["deck_id"] === "string" && typeof raw["revision"] === "number"
                        ? {
                            type: "deck",
                            deck_id: raw["deck_id"],
                            revision: raw["revision"],
                            applied_op_id: SlidesSync.op_id(raw["applied_op_id"]),
                            deck: Wire.is_record(raw["deck"]) ? SlidesCodec.deck(raw["deck"]) : null,
                        }
                        : undefined;
                case "deck_removed":
                    return typeof raw["deck_id"] === "string" ? { type: "deck_removed", deck_id: raw["deck_id"] } : undefined;
                case "refused":
                    return typeof raw["op_id"] === "string" && typeof raw["message"] === "string"
                        ? { type: "refused", op_id: raw["op_id"], message: raw["message"] }
                        : undefined;
                default:
                    return undefined;
            }
        } catch (err: unknown) {
            if (err instanceof SlidesError) {
                return undefined;
            }
            throw err;
        }
    }

    /**
     * @param raw - a broadcast command
     * @returns the command
     * @throws SlidesError when it is not one
     */
    static command(raw: unknown): StoreCommand {
        const record = SlidesCodec.record(raw, "a command");
        const deck_id = record["deck_id"];
        switch (record["kind"]) {
            case "library":
                return { kind: "library", op: SlidesCodec.library_op(record["op"]) };
            case "deck":
                if (typeof deck_id !== "string") {
                    throw new SlidesError("a deck command names no deck");
                }
                return { kind: "deck", deck_id, op: SlidesCodec.deck_op(record["op"]) };
            case "create_deck": {
                const group_id = record["group_id"];
                return { kind: "create_deck", deck: SlidesCodec.deck(record["deck"]), group_id: typeof group_id === "string" ? group_id : null };
            }
            case "duplicate_deck": {
                const new_deck_id = record["new_deck_id"];
                if (typeof deck_id !== "string" || typeof new_deck_id !== "string") {
                    throw new SlidesError("a duplicate command names no deck");
                }
                return { kind: "duplicate_deck", deck_id, new_deck_id };
            }
            case "delete_deck":
                if (typeof deck_id !== "string") {
                    throw new SlidesError("a delete command names no deck");
                }
                return { kind: "delete_deck", deck_id };
            default:
                throw new SlidesError("an unknown command");
        }
    }

    /**
     * @param deck_id - a deck's id
     * @returns its file's path
     */
    static deck_path(deck_id: string): string {
        return `${SlidesSync.DECK_FOLDER}/${SlidesSync.safe(deck_id)}.json`;
    }

    /**
     * @param deck_id - a deck's id
     * @param asset_id - a picture's id
     * @returns the picture's file's path
     */
    static asset_path(deck_id: string, asset_id: string): string {
        return `${SlidesSync.ASSET_FOLDER}/${SlidesSync.safe(deck_id)}/${SlidesSync.safe(asset_id)}.txt`;
    }

    private static safe(id: string): string {
        if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) {
            throw new SlidesError(`${id} is not an id`);
        }
        return id;
    }

    private static op_id(raw: unknown): string | null {
        return typeof raw === "string" ? raw : null;
    }

    private static async read_text(path: string): Promise<string | undefined> {
        try {
            return await files.read(path);
        } catch (err: unknown) {
            if (err instanceof FailedError) {
                return undefined;
            }
            throw err;
        }
    }

    private static async delete_quietly(path: string): Promise<void> {
        try {
            await files.delete(path);
        } catch (err: unknown) {
            if (!(err instanceof FailedError)) {
                throw err;
            }
        }
    }
}
