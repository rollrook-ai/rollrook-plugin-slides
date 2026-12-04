import { SlidesError } from "./slides-error.js";

/** The built-in layouts a slide is drawn with; `custom` draws the slide's own HTML. */
export type LayoutName =
    | "title"
    | "section"
    | "bullets"
    | "two_column"
    | "big_number"
    | "chart"
    | "image"
    | "quote"
    | "code"
    | "custom";

/** How a slide comes in while presenting. */
export type TransitionName = "fade" | "slide" | "zoom" | "none";

/** The charts the chart layout draws. */
export type ChartKind = "column" | "bar" | "line" | "area" | "donut" | "pie";

/** How an image fills its place. */
export type ImageFit = "cover" | "contain";

/** Where the image layout puts its image. */
export type ImageSide = "full" | "left" | "right";

/** The deck's accent, drawn in a light and a dark tone so it reads in either theme. */
export type AccentName = "ink" | "iris" | "ocean" | "jade" | "rose" | "plum";

/** The deck's typeface family. */
export type TypefaceName = "sans" | "serif" | "rounded" | "mono";

/** One named row of numbers in a chart. */
export interface ChartSeries {
    name: string;
    list_values: number[];
}

/** What the chart layout draws: the kind, the labels along it, and up to six series. */
export interface ChartSpec {
    kind: ChartKind;
    list_labels: string[];
    list_series: ChartSeries[];
    /** Put before each value, such as `$`. */
    unit_prefix: string;
    /** Put after each value, such as `%` or ` k`. */
    unit_suffix: string;
    /** The label drawn in the accent, the others quieter; null for none. */
    highlight: number | null;
}

/** One column of the two-column layout. */
export interface SlideColumn {
    heading: string;
    body: string;
    list_bullets: string[];
}

/**
 * One slide: a layout and the fields it draws, or its own HTML, with CSS and
 * script of its own, speaker notes and a transition. Text fields are plain
 * text with `**bold**`, `*italic*` and `` `code` ``.
 */
export interface Slide {
    id: string;
    layout: LayoutName;
    title: string;
    subtitle: string;
    body: string;
    list_bullets: string[];
    list_columns: SlideColumn[];
    /** The big number layout's figure, as written: `48%`, `$2.4M`. */
    number: string;
    /** What the big number counts. */
    label: string;
    chart: ChartSpec | null;
    /** An asset's id. */
    image: string | null;
    image_fit: ImageFit;
    image_side: ImageSide;
    caption: string;
    quote: string;
    attribution: string;
    code: string;
    language: string;
    /** The slide's own markup: the whole slide for `custom`, added under the layout otherwise. */
    html: string;
    css: string;
    js: string;
    notes: string;
    transition: TransitionName;
    /** Draw the slide on the accent rather than the theme's surface. */
    is_accent: boolean;
}

/** How a deck looks beyond the theme RollRook shows in. */
export interface DeckTheme {
    accent: AccentName;
    typeface: TypefaceName;
    /** CSS for every slide of the deck. */
    css: string;
}

/** A picture kept with a deck; its bytes live in a file of their own. */
export interface DeckAsset {
    id: string;
    name: string;
    mime: string;
    width: number;
    height: number;
    /** The size of its data URL, in characters. */
    bytes: number;
    added_at: string;
}

/** One deck, as `decks/<id>.json` keeps it. */
export interface Deck {
    schema: number;
    id: string;
    title: string;
    theme: DeckTheme;
    list_slides: Slide[];
    list_assets: DeckAsset[];
    created_at: string;
    updated_at: string;
    revision: number;
}

/** A group of decks in the list. */
export interface DeckGroup {
    id: string;
    name: string;
    is_collapsed: boolean;
    created_at: string;
}

/** A deck as the list shows it, kept in `library.json` beside its group and whether it is archived. */
export interface DeckEntry {
    id: string;
    title: string;
    /** Its group; null for the decks outside any group. */
    group_id: string | null;
    /** When it was archived, ISO 8601; null while it is in the list. */
    archived_at: string | null;
    created_at: string;
    updated_at: string;
    slide_count: number;
    first_slide_id: string | null;
    accent: AccentName;
}

/** Every deck's entry and the groups, in the order the list shows them. */
export interface Library {
    schema: number;
    revision: number;
    list_groups: DeckGroup[];
    list_entries: DeckEntry[];
}

/** A change to one deck. */
export type DeckOp =
    | { kind: "rename_deck"; title: string }
    | { kind: "set_theme"; accent?: AccentName; typeface?: TypefaceName; css?: string }
    | { kind: "add_slide"; slide: Slide; index: number }
    | { kind: "replace_slide"; slide: Slide }
    | { kind: "set_notes"; slide_id: string; notes: string }
    | { kind: "move_slide"; slide_id: string; index: number }
    | { kind: "delete_slide"; slide_id: string }
    | { kind: "add_asset"; asset: DeckAsset }
    | { kind: "remove_asset"; asset_id: string };

/** A change to the list: its groups, where each deck is, and archiving. */
export type LibraryOp =
    | { kind: "create_group"; group: DeckGroup }
    | { kind: "rename_group"; group_id: string; name: string }
    | { kind: "delete_group"; group_id: string }
    | { kind: "collapse_group"; group_id: string; is_collapsed: boolean }
    | { kind: "move_deck"; deck_id: string; group_id: string | null; index: number | null }
    | { kind: "archive_deck"; deck_id: string }
    | { kind: "restore_deck"; deck_id: string }
    | { kind: "remove_deck"; deck_id: string }
    | { kind: "put_entry"; entry: DeckEntry };

/** The deck model: its limits, its defaults and how each change applies, without touching any file. */
export class SlidesModel {
    static readonly LIBRARY_SCHEMA = 2;

    static readonly DECK_SCHEMA = 1;

    static readonly LIST_LAYOUTS: readonly LayoutName[] = [
        "title",
        "section",
        "bullets",
        "two_column",
        "big_number",
        "chart",
        "image",
        "quote",
        "code",
        "custom",
    ];

    static readonly LIST_TRANSITIONS: readonly TransitionName[] = ["fade", "slide", "zoom", "none"];

    static readonly LIST_CHART_KINDS: readonly ChartKind[] = ["column", "bar", "line", "area", "donut", "pie"];

    static readonly LIST_ACCENTS: readonly AccentName[] = ["ink", "iris", "ocean", "jade", "rose", "plum"];

    static readonly LIST_TYPEFACES: readonly TypefaceName[] = ["sans", "serif", "rounded", "mono"];

    static readonly TITLE_MAX = 200;

    static readonly TEXT_MAX = 2000;

    static readonly NOTES_MAX = 5000;

    static readonly BULLET_MAX_COUNT = 12;

    static readonly COLUMN_MAX_COUNT = 3;

    static readonly CODE_MAX = 8000;

    static readonly HTML_MAX = 60_000;

    static readonly CSS_MAX = 30_000;

    static readonly JS_MAX = 30_000;

    static readonly SLIDE_MAX_COUNT = 200;

    static readonly ASSET_MAX_COUNT = 60;

    static readonly GROUP_NAME_MAX = 60;

    static readonly GROUP_MAX_COUNT = 50;

    static readonly CHART_LABEL_MAX_COUNT = 24;

    static readonly CHART_SERIES_MAX_COUNT = 6;

    static readonly ID_RANDOM_LENGTH = 8;

    static readonly ID_RADIX = 36;

    /**
     * @param prefix - what the id names, such as `d` for a deck
     * @returns a new id, unlikely to collide
     */
    static new_id(prefix: string): string {
        const time = Date.now().toString(SlidesModel.ID_RADIX);
        const random = Math.random().toString(SlidesModel.ID_RADIX).slice(2, 2 + SlidesModel.ID_RANDOM_LENGTH);
        return `${prefix}-${time}${random}`;
    }

    /**
     * @returns a library with no decks and no groups
     */
    static empty_library(): Library {
        return {
            schema: SlidesModel.LIBRARY_SCHEMA,
            revision: 0,
            list_groups: [],
            list_entries: [],
        };
    }

    /**
     * @returns the theme a new deck starts with
     */
    static default_theme(): DeckTheme {
        return {
            accent: "iris",
            typeface: "sans",
            css: "",
        };
    }

    /**
     * @param title - the deck's title
     * @param now - when it is made
     * @returns a deck with no slides
     */
    static empty_deck(title: string, now: Date): Deck {
        const at = now.toISOString();
        return {
            schema: SlidesModel.DECK_SCHEMA,
            id: SlidesModel.new_id("d"),
            title: SlidesModel.clean_title(title),
            theme: SlidesModel.default_theme(),
            list_slides: [],
            list_assets: [],
            created_at: at,
            updated_at: at,
            revision: 0,
        };
    }

    /**
     * @param layout - the slide's layout
     * @returns a slide of that layout with every field empty
     */
    static blank_slide(layout: LayoutName): Slide {
        return {
            id: SlidesModel.new_id("s"),
            layout,
            title: "",
            subtitle: "",
            body: "",
            list_bullets: [],
            list_columns: [],
            number: "",
            label: "",
            chart: null,
            image: null,
            image_fit: "cover",
            image_side: "full",
            caption: "",
            quote: "",
            attribution: "",
            code: "",
            language: "",
            html: "",
            css: "",
            js: "",
            notes: "",
            transition: "fade",
            is_accent: false,
        };
    }

    /**
     * @param title - a title as given
     * @returns it trimmed, never empty, at most `TITLE_MAX` characters
     */
    static clean_title(title: string): string {
        const trimmed = title.trim().slice(0, SlidesModel.TITLE_MAX);
        return trimmed === "" ? "Untitled deck" : trimmed;
    }

    /**
     * Apply a change to a deck.
     *
     * @param deck - the deck as it is
     * @param op - the change
     * @param now - when it is made
     * @returns the deck changed, a copy
     * @throws SlidesError when the change names a slide or asset the deck lacks, or breaks a limit
     */
    static apply_deck(deck: Deck, op: DeckOp, now: Date): Deck {
        const next: Deck = structuredClone(deck);
        switch (op.kind) {
            case "rename_deck":
                next.title = SlidesModel.clean_title(op.title);
                break;
            case "set_theme":
                if (op.accent !== undefined) {
                    next.theme.accent = op.accent;
                }
                if (op.typeface !== undefined) {
                    next.theme.typeface = op.typeface;
                }
                if (op.css !== undefined) {
                    next.theme.css = SlidesModel.limit(op.css, SlidesModel.CSS_MAX, "the deck's CSS");
                }
                break;
            case "add_slide": {
                if (next.list_slides.length >= SlidesModel.SLIDE_MAX_COUNT) {
                    throw new SlidesError(`a deck holds at most ${SlidesModel.SLIDE_MAX_COUNT} slides`);
                }
                if (next.list_slides.some((slide: Slide) => slide.id === op.slide.id)) {
                    throw new SlidesError(`the deck already has a slide ${op.slide.id}`);
                }
                SlidesModel.check_image(next, op.slide);
                next.list_slides.splice(SlidesModel.clamp_index(op.index, next.list_slides.length), 0, structuredClone(op.slide));
                break;
            }
            case "replace_slide": {
                const index = SlidesModel.slide_index(next, op.slide.id);
                SlidesModel.check_image(next, op.slide);
                next.list_slides[index] = structuredClone(op.slide);
                break;
            }
            case "set_notes": {
                const target = next.list_slides[SlidesModel.slide_index(next, op.slide_id)];
                if (target !== undefined) {
                    target.notes = SlidesModel.limit(op.notes, SlidesModel.NOTES_MAX, "the notes");
                }
                break;
            }
            case "move_slide": {
                const index = SlidesModel.slide_index(next, op.slide_id);
                const [moved] = next.list_slides.splice(index, 1);
                if (moved !== undefined) {
                    next.list_slides.splice(SlidesModel.clamp_index(op.index, next.list_slides.length), 0, moved);
                }
                break;
            }
            case "delete_slide":
                next.list_slides.splice(SlidesModel.slide_index(next, op.slide_id), 1);
                break;
            case "add_asset":
                if (next.list_assets.length >= SlidesModel.ASSET_MAX_COUNT) {
                    throw new SlidesError(`a deck keeps at most ${SlidesModel.ASSET_MAX_COUNT} pictures`);
                }
                next.list_assets = next.list_assets.filter((asset: DeckAsset) => asset.id !== op.asset.id);
                next.list_assets.push(structuredClone(op.asset));
                break;
            case "remove_asset":
                if (next.list_slides.some((slide: Slide) => slide.image === op.asset_id)) {
                    throw new SlidesError("a slide still shows this picture");
                }
                next.list_assets = next.list_assets.filter((asset: DeckAsset) => asset.id !== op.asset_id);
                break;
        }
        next.revision = deck.revision + 1;
        next.updated_at = now.toISOString();
        return next;
    }

    /**
     * Apply a change to the list.
     *
     * @param library - the list as it is
     * @param op - the change
     * @param now - when it is made
     * @returns the list changed, a copy
     * @throws SlidesError when the change names a group or deck the list lacks, or breaks a limit
     */
    static apply_library(library: Library, op: LibraryOp, now: Date): Library {
        const next: Library = structuredClone(library);
        switch (op.kind) {
            case "create_group":
                if (next.list_groups.length >= SlidesModel.GROUP_MAX_COUNT) {
                    throw new SlidesError(`there can be at most ${SlidesModel.GROUP_MAX_COUNT} groups`);
                }
                next.list_groups.push({ ...op.group, name: SlidesModel.group_name(op.group.name) });
                break;
            case "rename_group":
                SlidesModel.group(next, op.group_id).name = SlidesModel.group_name(op.name);
                break;
            case "delete_group":
                SlidesModel.group(next, op.group_id);
                next.list_groups = next.list_groups.filter((group: DeckGroup) => group.id !== op.group_id);
                for (const entry of next.list_entries) {
                    if (entry.group_id === op.group_id) {
                        entry.group_id = null;
                    }
                }
                break;
            case "collapse_group":
                SlidesModel.group(next, op.group_id).is_collapsed = op.is_collapsed;
                break;
            case "move_deck": {
                if (op.group_id !== null) {
                    SlidesModel.group(next, op.group_id);
                }
                const index = SlidesModel.entry_index(next, op.deck_id);
                const [entry] = next.list_entries.splice(index, 1);
                if (entry === undefined) {
                    break;
                }
                entry.group_id = op.group_id;
                const list_siblings = next.list_entries
                    .map((candidate: DeckEntry, position: number) => ({ candidate, position }))
                    .filter(({ candidate }) => candidate.group_id === op.group_id && candidate.archived_at === null);
                const target = op.index === null ? list_siblings.length : SlidesModel.clamp_index(op.index, list_siblings.length);
                const before = list_siblings[target];
                const last = list_siblings[list_siblings.length - 1];
                const at = before !== undefined ? before.position : last !== undefined ? last.position + 1 : next.list_entries.length;
                next.list_entries.splice(at, 0, entry);
                break;
            }
            case "archive_deck":
                SlidesModel.entry(next, op.deck_id).archived_at = now.toISOString();
                break;
            case "restore_deck": {
                const entry = SlidesModel.entry(next, op.deck_id);
                entry.archived_at = null;
                if (entry.group_id !== null && !next.list_groups.some((group: DeckGroup) => group.id === entry.group_id)) {
                    entry.group_id = null;
                }
                break;
            }
            case "remove_deck":
                SlidesModel.entry(next, op.deck_id);
                next.list_entries = next.list_entries.filter((entry: DeckEntry) => entry.id !== op.deck_id);
                break;
            case "put_entry": {
                const index = next.list_entries.findIndex((entry: DeckEntry) => entry.id === op.entry.id);
                if (index === -1) {
                    next.list_entries.unshift(structuredClone(op.entry));
                } else {
                    next.list_entries[index] = structuredClone(op.entry);
                }
                break;
            }
        }
        next.revision = library.revision + 1;
        return next;
    }

    /**
     * The entry a deck shows under in the list, keeping where it was.
     *
     * @param deck - the deck
     * @param previous - its entry before, or undefined for a new deck
     * @param group_id - the group a new deck goes in
     * @returns the entry
     */
    static entry_of(deck: Deck, previous: DeckEntry | undefined, group_id: string | null = null): DeckEntry {
        return {
            id: deck.id,
            title: deck.title,
            group_id: previous?.group_id ?? group_id,
            archived_at: previous?.archived_at ?? null,
            created_at: deck.created_at,
            updated_at: deck.updated_at,
            slide_count: deck.list_slides.length,
            first_slide_id: deck.list_slides[0]?.id ?? null,
            accent: deck.theme.accent,
        };
    }

    /**
     * @param library - the list
     * @param deck_id - a deck's id
     * @returns its entry
     * @throws SlidesError when the list has no such deck
     */
    static entry(library: Library, deck_id: string): DeckEntry {
        return library.list_entries[SlidesModel.entry_index(library, deck_id)] as DeckEntry;
    }

    /**
     * @param library - the list
     * @param group_id - a group's id
     * @returns the group
     * @throws SlidesError when there is no such group
     */
    static group(library: Library, group_id: string): DeckGroup {
        const group = library.list_groups.find((candidate: DeckGroup) => candidate.id === group_id);
        if (group === undefined) {
            throw new SlidesError(`there is no group ${group_id}`);
        }
        return group;
    }

    /**
     * @param deck - a deck
     * @param slide_id - a slide's id
     * @returns its position in the deck
     * @throws SlidesError when the deck has no such slide
     */
    static slide_index(deck: Deck, slide_id: string): number {
        const index = deck.list_slides.findIndex((slide: Slide) => slide.id === slide_id);
        if (index === -1) {
            throw new SlidesError(`the deck has no slide ${slide_id}`);
        }
        return index;
    }

    /**
     * @param text - text as given
     * @param max - the most characters it may have
     * @param what - what it is, for the error
     * @returns the text
     * @throws SlidesError when it is longer
     */
    static limit(text: string, max: number, what: string): string {
        if (text.length > max) {
            throw new SlidesError(`${what} is longer than ${max} characters`);
        }
        return text;
    }

    private static entry_index(library: Library, deck_id: string): number {
        const index = library.list_entries.findIndex((entry: DeckEntry) => entry.id === deck_id);
        if (index === -1) {
            throw new SlidesError(`there is no deck ${deck_id}`);
        }
        return index;
    }

    private static group_name(name: string): string {
        const trimmed = name.trim();
        if (trimmed === "" || trimmed.length > SlidesModel.GROUP_NAME_MAX) {
            throw new SlidesError(`a group's name is 1 to ${SlidesModel.GROUP_NAME_MAX} characters`);
        }
        return trimmed;
    }

    private static check_image(deck: Deck, slide: Slide): void {
        if (slide.image !== null && !deck.list_assets.some((asset: DeckAsset) => asset.id === slide.image)) {
            throw new SlidesError(`the deck has no picture ${slide.image}; add it with add_asset first`);
        }
    }

    private static clamp_index(index: number, length: number): number {
        if (!Number.isFinite(index)) {
            return length;
        }
        return Math.max(0, Math.min(Math.trunc(index), length));
    }
}
