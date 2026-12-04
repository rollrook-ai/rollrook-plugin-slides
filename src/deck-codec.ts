import { Wire } from "@rollrook-ai/sdk";
import type { JsonValue } from "@rollrook-ai/sdk";
import type {
    AccentName,
    ChartKind,
    ChartSeries,
    ChartSpec,
    Deck,
    DeckAsset,
    DeckEntry,
    DeckGroup,
    DeckOp,
    DeckTheme,
    ImageFit,
    ImageSide,
    Library,
    LibraryOp,
    Slide,
    SlideColumn,
    TransitionName,
    TypefaceName,
} from "./deck-model.js";
import { SlidesModel } from "./deck-model.js";
import { SlidesError } from "./slides-error.js";

/**
 * Reads the plugin's files and messages back into the deck model, checking
 * every field, and brings older files up to the current schema: a library
 * of schema 1 had neither groups nor archiving.
 */
export class SlidesCodec {
    /**
     * @param value - any of the plugin's records
     * @returns it as a JSON value, for a file or a broadcast
     * @throws SlidesError when it holds something JSON cannot
     */
    static json(value: unknown): JsonValue {
        const copy: unknown = JSON.parse(JSON.stringify(value ?? null));
        if (!Wire.is_json(copy)) {
            throw new SlidesError("the value is not JSON");
        }
        return copy;
    }

    /**
     * @param text - a file's text
     * @param what - what the file is, for the error
     * @returns the parsed value
     * @throws SlidesError when it is not JSON
     */
    static parse(text: string, what: string): unknown {
        try {
            return JSON.parse(text);
        } catch (err: unknown) {
            if (err instanceof SyntaxError) {
                throw new SlidesError(`${what} is not JSON: ${err.message}`);
            }
            throw err;
        }
    }

    /**
     * Read `library.json`, migrating an older schema.
     *
     * @param raw - the parsed file
     * @returns the library at the current schema
     * @throws SlidesError when it is not a library, or is from a newer version of the plugin
     */
    static library(raw: unknown): Library {
        const record = SlidesCodec.record(raw, "the library");
        const schema = SlidesCodec.number(record, "schema", 1);
        if (schema > SlidesModel.LIBRARY_SCHEMA) {
            throw new SlidesError(`the library is from a newer version of Slides (schema ${schema})`);
        }
        const migrated = schema < 2 ? SlidesCodec.library_from_1(record) : record;
        const list_groups = SlidesCodec.array(migrated, "list_groups").map((group: unknown) => SlidesCodec.group(group));
        const set_group_ids = new Set(list_groups.map((group: DeckGroup) => group.id));
        const list_entries = SlidesCodec.array(migrated, "list_entries").map((entry: unknown) => SlidesCodec.entry(entry, set_group_ids));
        return {
            schema: SlidesModel.LIBRARY_SCHEMA,
            revision: SlidesCodec.number(migrated, "revision", 0),
            list_groups,
            list_entries,
        };
    }

    /**
     * Read `decks/<id>.json`.
     *
     * @param raw - the parsed file
     * @returns the deck
     * @throws SlidesError when it is not a deck, or is from a newer version of the plugin
     */
    static deck(raw: unknown): Deck {
        const record = SlidesCodec.record(raw, "the deck");
        const schema = SlidesCodec.number(record, "schema", SlidesModel.DECK_SCHEMA);
        if (schema > SlidesModel.DECK_SCHEMA) {
            throw new SlidesError(`the deck is from a newer version of Slides (schema ${schema})`);
        }
        return {
            schema: SlidesModel.DECK_SCHEMA,
            id: SlidesCodec.id(record, "the deck"),
            title: SlidesModel.clean_title(SlidesCodec.string(record, "title")),
            theme: SlidesCodec.theme(record["theme"]),
            list_slides: SlidesCodec.array(record, "list_slides").map((slide: unknown) => SlidesCodec.slide(slide)),
            list_assets: SlidesCodec.array(record, "list_assets").map((asset: unknown) => SlidesCodec.asset(asset)),
            created_at: SlidesCodec.string(record, "created_at"),
            updated_at: SlidesCodec.string(record, "updated_at"),
            revision: SlidesCodec.number(record, "revision", 0),
        };
    }

    /**
     * @param raw - a kept slide
     * @returns the slide, with defaults for fields it lacks
     * @throws SlidesError when it is not a slide
     */
    static slide(raw: unknown): Slide {
        const record = SlidesCodec.record(raw, "a slide");
        const slide = SlidesModel.blank_slide(SlidesCodec.choice(record, "layout", SlidesModel.LIST_LAYOUTS, "bullets"));
        const image = record["image"];
        return {
            ...slide,
            id: SlidesCodec.id(record, "a slide"),
            title: SlidesCodec.string(record, "title"),
            subtitle: SlidesCodec.string(record, "subtitle"),
            body: SlidesCodec.string(record, "body"),
            list_bullets: SlidesCodec.strings(record, "list_bullets"),
            list_columns: SlidesCodec.array(record, "list_columns").map((column: unknown) => SlidesCodec.column(column)),
            number: SlidesCodec.string(record, "number"),
            label: SlidesCodec.string(record, "label"),
            chart: record["chart"] === null || record["chart"] === undefined ? null : SlidesCodec.chart(record["chart"]),
            image: typeof image === "string" ? image : null,
            image_fit: SlidesCodec.choice<ImageFit>(record, "image_fit", ["cover", "contain"], "cover"),
            image_side: SlidesCodec.choice<ImageSide>(record, "image_side", ["full", "left", "right"], "full"),
            caption: SlidesCodec.string(record, "caption"),
            quote: SlidesCodec.string(record, "quote"),
            attribution: SlidesCodec.string(record, "attribution"),
            code: SlidesCodec.string(record, "code"),
            language: SlidesCodec.string(record, "language"),
            html: SlidesCodec.string(record, "html"),
            css: SlidesCodec.string(record, "css"),
            js: SlidesCodec.string(record, "js"),
            notes: SlidesCodec.string(record, "notes"),
            transition: SlidesCodec.choice<TransitionName>(record, "transition", SlidesModel.LIST_TRANSITIONS, "fade"),
            is_accent: record["is_accent"] === true,
        };
    }

    /**
     * @param raw - a kept or broadcast chart
     * @returns the chart
     * @throws SlidesError when it is not one
     */
    static chart(raw: unknown): ChartSpec {
        const record = SlidesCodec.record(raw, "a chart");
        const highlight = record["highlight"];
        return {
            kind: SlidesCodec.choice<ChartKind>(record, "kind", SlidesModel.LIST_CHART_KINDS, "column"),
            list_labels: SlidesCodec.strings(record, "list_labels"),
            list_series: SlidesCodec.array(record, "list_series").map((series: unknown): ChartSeries => {
                const series_record = SlidesCodec.record(series, "a chart's series");
                return {
                    name: SlidesCodec.string(series_record, "name"),
                    list_values: SlidesCodec.array(series_record, "list_values").map((value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0)),
                };
            }),
            unit_prefix: SlidesCodec.string(record, "unit_prefix"),
            unit_suffix: SlidesCodec.string(record, "unit_suffix"),
            highlight: typeof highlight === "number" && Number.isInteger(highlight) ? highlight : null,
        };
    }

    /**
     * @param raw - a broadcast change to a deck
     * @returns the change
     * @throws SlidesError when it is not one
     */
    static deck_op(raw: unknown): DeckOp {
        const record = SlidesCodec.record(raw, "a deck change");
        switch (record["kind"]) {
            case "rename_deck":
                return { kind: "rename_deck", title: SlidesCodec.string(record, "title") };
            case "set_theme": {
                const op: DeckOp = { kind: "set_theme" };
                if (typeof record["accent"] === "string") {
                    op.accent = SlidesCodec.choice<AccentName>(record, "accent", SlidesModel.LIST_ACCENTS, "iris");
                }
                if (typeof record["typeface"] === "string") {
                    op.typeface = SlidesCodec.choice<TypefaceName>(record, "typeface", SlidesModel.LIST_TYPEFACES, "sans");
                }
                if (typeof record["css"] === "string") {
                    op.css = record["css"];
                }
                return op;
            }
            case "add_slide":
                return { kind: "add_slide", slide: SlidesCodec.slide(record["slide"]), index: SlidesCodec.number(record, "index", 0) };
            case "replace_slide":
                return { kind: "replace_slide", slide: SlidesCodec.slide(record["slide"]) };
            case "set_notes":
                return { kind: "set_notes", slide_id: SlidesCodec.string(record, "slide_id"), notes: SlidesCodec.string(record, "notes") };
            case "move_slide":
                return { kind: "move_slide", slide_id: SlidesCodec.string(record, "slide_id"), index: SlidesCodec.number(record, "index", 0) };
            case "delete_slide":
                return { kind: "delete_slide", slide_id: SlidesCodec.string(record, "slide_id") };
            case "add_asset":
                return { kind: "add_asset", asset: SlidesCodec.asset(record["asset"]) };
            case "remove_asset":
                return { kind: "remove_asset", asset_id: SlidesCodec.string(record, "asset_id") };
            default:
                throw new SlidesError("an unknown deck change");
        }
    }

    /**
     * @param raw - a broadcast change to the list
     * @returns the change
     * @throws SlidesError when it is not one
     */
    static library_op(raw: unknown): LibraryOp {
        const record = SlidesCodec.record(raw, "a list change");
        switch (record["kind"]) {
            case "create_group":
                return { kind: "create_group", group: SlidesCodec.group(record["group"]) };
            case "rename_group":
                return { kind: "rename_group", group_id: SlidesCodec.string(record, "group_id"), name: SlidesCodec.string(record, "name") };
            case "delete_group":
                return { kind: "delete_group", group_id: SlidesCodec.string(record, "group_id") };
            case "collapse_group":
                return { kind: "collapse_group", group_id: SlidesCodec.string(record, "group_id"), is_collapsed: record["is_collapsed"] === true };
            case "move_deck": {
                const group_id = record["group_id"];
                const index = record["index"];
                return {
                    kind: "move_deck",
                    deck_id: SlidesCodec.string(record, "deck_id"),
                    group_id: typeof group_id === "string" ? group_id : null,
                    index: typeof index === "number" && Number.isFinite(index) ? index : null,
                };
            }
            case "archive_deck":
                return { kind: "archive_deck", deck_id: SlidesCodec.string(record, "deck_id") };
            case "restore_deck":
                return { kind: "restore_deck", deck_id: SlidesCodec.string(record, "deck_id") };
            case "remove_deck":
                return { kind: "remove_deck", deck_id: SlidesCodec.string(record, "deck_id") };
            case "put_entry":
                return { kind: "put_entry", entry: SlidesCodec.entry(record["entry"], undefined) };
            default:
                throw new SlidesError("an unknown list change");
        }
    }

    /**
     * @param raw - a kept or broadcast asset
     * @returns the asset
     * @throws SlidesError when it is not one
     */
    static asset(raw: unknown): DeckAsset {
        const record = SlidesCodec.record(raw, "a picture");
        return {
            id: SlidesCodec.id(record, "a picture"),
            name: SlidesCodec.string(record, "name"),
            mime: SlidesCodec.string(record, "mime"),
            width: SlidesCodec.number(record, "width", 0),
            height: SlidesCodec.number(record, "height", 0),
            bytes: SlidesCodec.number(record, "bytes", 0),
            added_at: SlidesCodec.string(record, "added_at"),
        };
    }

    /**
     * @param raw - a kept or broadcast group
     * @returns the group
     * @throws SlidesError when it is not one
     */
    static group(raw: unknown): DeckGroup {
        const record = SlidesCodec.record(raw, "a group");
        return {
            id: SlidesCodec.id(record, "a group"),
            name: SlidesCodec.string(record, "name").trim() || "Group",
            is_collapsed: record["is_collapsed"] === true,
            created_at: SlidesCodec.string(record, "created_at"),
        };
    }

    /**
     * @param raw - any value
     * @param what - what it should be, for the error
     * @returns it as a record
     * @throws SlidesError when it is not an object
     */
    static record(raw: unknown, what: string): Record<string, unknown> {
        if (!Wire.is_record(raw)) {
            throw new SlidesError(`${what} is not an object`);
        }
        return raw;
    }

    private static library_from_1(record: Record<string, unknown>): Record<string, unknown> {
        return {
            revision: record["revision"],
            list_groups: [],
            list_entries: SlidesCodec.array(record, "list_decks").map((entry: unknown) => ({
                ...SlidesCodec.record(entry, "a deck's entry"),
                group_id: null,
                archived_at: null,
            })),
        };
    }

    private static entry(raw: unknown, set_group_ids: Set<string> | undefined): DeckEntry {
        const record = SlidesCodec.record(raw, "a deck's entry");
        const group_id = record["group_id"];
        const archived_at = record["archived_at"];
        const first_slide_id = record["first_slide_id"];
        const is_known_group = typeof group_id === "string" && (set_group_ids === undefined || set_group_ids.has(group_id));
        return {
            id: SlidesCodec.id(record, "a deck's entry"),
            title: SlidesModel.clean_title(SlidesCodec.string(record, "title")),
            group_id: is_known_group ? group_id : null,
            archived_at: typeof archived_at === "string" ? archived_at : null,
            created_at: SlidesCodec.string(record, "created_at"),
            updated_at: SlidesCodec.string(record, "updated_at"),
            slide_count: SlidesCodec.number(record, "slide_count", 0),
            first_slide_id: typeof first_slide_id === "string" ? first_slide_id : null,
            accent: SlidesCodec.choice<AccentName>(record, "accent", SlidesModel.LIST_ACCENTS, "iris"),
        };
    }

    private static theme(raw: unknown): DeckTheme {
        if (!Wire.is_record(raw)) {
            return SlidesModel.default_theme();
        }
        return {
            accent: SlidesCodec.choice<AccentName>(raw, "accent", SlidesModel.LIST_ACCENTS, "iris"),
            typeface: SlidesCodec.choice<TypefaceName>(raw, "typeface", SlidesModel.LIST_TYPEFACES, "sans"),
            css: SlidesCodec.string(raw, "css"),
        };
    }

    private static column(raw: unknown): SlideColumn {
        const record = SlidesCodec.record(raw, "a column");
        return {
            heading: SlidesCodec.string(record, "heading"),
            body: SlidesCodec.string(record, "body"),
            list_bullets: SlidesCodec.strings(record, "list_bullets"),
        };
    }

    private static id(record: Record<string, unknown>, what: string): string {
        const id = record["id"];
        if (typeof id !== "string" || id === "") {
            throw new SlidesError(`${what} has no id`);
        }
        return id;
    }

    private static string(record: Record<string, unknown>, key: string): string {
        const value = record[key];
        return typeof value === "string" ? value : "";
    }

    private static number(record: Record<string, unknown>, key: string, fallback: number): number {
        const value = record[key];
        return typeof value === "number" && Number.isFinite(value) ? value : fallback;
    }

    private static array(record: Record<string, unknown>, key: string): unknown[] {
        const value = record[key];
        return Array.isArray(value) ? value : [];
    }

    private static strings(record: Record<string, unknown>, key: string): string[] {
        return SlidesCodec.array(record, key).filter((value: unknown): value is string => typeof value === "string");
    }

    private static choice<T extends string>(record: Record<string, unknown>, key: string, list_choices: readonly T[], fallback: T): T {
        const value = record[key];
        return list_choices.find((choice: T) => choice === value) ?? fallback;
    }
}
