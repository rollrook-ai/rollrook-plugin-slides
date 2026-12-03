import { InvalidParamsError } from "@rollrook-ai/sdk";
import type { JsonObject, JsonValue, ToolPreview, ToolResult } from "@rollrook-ai/sdk";
import { AssetImage } from "./asset-image.js";
import type {
    AccentName,
    ChartKind,
    ChartSeries,
    ChartSpec,
    Deck,
    DeckAsset,
    DeckEntry,
    DeckGroup,
    ImageFit,
    ImageSide,
    LayoutName,
    Library,
    Slide,
    SlideColumn,
    TransitionName,
    TypefaceName,
} from "./deck-model.js";
import { SlidesModel } from "./deck-model.js";
import type { SlidesRepository } from "./slides-store.js";
import { SlideTheme } from "./slide-theme.js";

/**
 * The tools RollRook's assistant makes and changes decks with, as the
 * manifest declares them under `contributes.raven.tools`. A slide is read
 * and written in the wire form the manifest describes (`bullets`,
 * `columns`, `chart.series[].values`) and kept in the model's form. Each
 * change returns what it changed, an `undo`, and an `open` that shows the
 * deck at the slide changed; deleting a deck or a picture asks first.
 */
export class SlidesTools {
    /** The tools that ask the user before they run. */
    static readonly LIST_CONFIRMED_TOOLS = ["delete_deck", "remove_asset"];

    /** Every tool, as the manifest names them. */
    static readonly LIST_TOOLS = [
        "list_decks",
        "list_archived",
        "read_deck",
        "read_slide",
        "current_slide",
        "create_deck",
        "rename_deck",
        "set_theme",
        "delete_deck",
        "archive_deck",
        "restore_deck",
        "add_slide",
        "update_slide",
        "move_slide",
        "delete_slide",
        "add_asset",
        "remove_asset",
        "list_groups",
        "create_group",
        "rename_group",
        "delete_group",
        "move_deck",
    ];

    /** The slide fields a tool reads, in wire form. */
    static readonly LIST_SLIDE_FIELDS = [
        "layout",
        "title",
        "subtitle",
        "body",
        "bullets",
        "columns",
        "number",
        "label",
        "chart",
        "image",
        "image_fit",
        "image_side",
        "caption",
        "quote",
        "attribution",
        "code",
        "language",
        "html",
        "css",
        "js",
        "notes",
        "transition",
        "accent",
    ];

    /** How much of a slide's own markup, CSS or script `read_deck` shows before cutting it. */
    static readonly OUTLINE_CODE_MAX = 280;

    /** The most slides `create_deck` takes at once. */
    static readonly CREATE_SLIDE_MAX = 40;

    private readonly repository: SlidesRepository;

    /**
     * @param repository - the store the tools act on
     */
    constructor(repository: SlidesRepository) {
        this.repository = repository;
    }

    /**
     * Run a tool.
     *
     * @param name - the tool's name
     * @param input - its input
     * @returns what the assistant reads, with `undo` and `open` for a change
     * @throws InvalidParamsError for bad input, SlidesError when the change cannot be made
     */
    async run(name: string, input: JsonObject): Promise<ToolResult> {
        switch (name) {
            case "list_decks":
                return this.list_decks(input);
            case "list_archived":
                return this.list_archived();
            case "read_deck":
                return this.read_deck(input);
            case "read_slide":
                return this.read_slide(input);
            case "current_slide":
                return this.current_slide();
            case "create_deck":
                return this.create_deck(input);
            case "rename_deck":
                return this.rename_deck(input);
            case "set_theme":
                return this.set_theme(input);
            case "delete_deck":
                return this.delete_deck(input);
            case "archive_deck":
                return this.archive_deck(input);
            case "restore_deck":
                return this.restore_deck(input);
            case "add_slide":
                return this.add_slide(input);
            case "update_slide":
                return this.update_slide(input);
            case "move_slide":
                return this.move_slide(input);
            case "delete_slide":
                return this.delete_slide(input);
            case "add_asset":
                return this.add_asset(input);
            case "remove_asset":
                return this.remove_asset(input);
            case "list_groups":
                return this.list_groups();
            case "create_group":
                return this.create_group(input);
            case "rename_group":
                return this.rename_group(input);
            case "delete_group":
                return this.delete_group(input);
            case "move_deck":
                return this.move_deck(input);
            default:
                throw new InvalidParamsError(`there is no tool ${name}`);
        }
    }

    /**
     * Say what a deletion would remove, for the approval card.
     *
     * @param name - `delete_deck` or `remove_asset`
     * @param input - its input
     * @returns one line naming what goes
     */
    async preview(name: string, input: JsonObject): Promise<ToolPreview> {
        const entry = this.require_entry(SlidesTools.string(input, "deck"));
        if (name === "delete_deck") {
            return { summary: `Delete the deck “${entry.title}” and its ${SlidesTools.count_text(entry.slide_count, "slide")} for good.` };
        }
        if (name === "remove_asset") {
            const deck = await this.repository.deck(entry.id);
            const asset = SlidesTools.require_asset(deck, SlidesTools.string(input, "asset"));
            return { summary: `Remove the picture “${asset.name}” from “${deck.title}”.` };
        }
        throw new InvalidParamsError(`${name} runs without a preview`);
    }

    private list_decks(input: JsonObject): ToolResult {
        const library = this.repository.library();
        const group_text = SlidesTools.optional_string(input, "group");
        const is_archived_too = input["include_archived"] === true;
        const group = group_text === undefined ? undefined : this.require_group(group_text);
        const list_entries = library.list_entries.filter((entry: DeckEntry) => (is_archived_too || entry.archived_at === null)
            && (group === undefined || entry.group_id === group.id));
        return {
            decks: list_entries.map((entry: DeckEntry) => SlidesTools.entry_out(library, entry)),
            groups: library.list_groups.map((candidate: DeckGroup) => SlidesTools.group_out(library, candidate)),
        };
    }

    private list_archived(): ToolResult {
        const library = this.repository.library();
        return {
            decks: library.list_entries
                .filter((entry: DeckEntry) => entry.archived_at !== null)
                .map((entry: DeckEntry) => SlidesTools.entry_out(library, entry)),
        };
    }

    private async read_deck(input: JsonObject): Promise<ToolResult> {
        const entry = this.require_entry(SlidesTools.string(input, "deck"));
        const deck = await this.repository.deck(entry.id);
        return {
            deck: SlidesTools.deck_out(this.repository.library(), entry, deck),
            slides: deck.list_slides.map((slide: Slide, index: number) => ({ number: index + 1, ...SlidesTools.slide_out(slide, false) })),
        };
    }

    private async read_slide(input: JsonObject): Promise<ToolResult> {
        const entry = this.require_entry(SlidesTools.string(input, "deck"));
        const deck = await this.repository.deck(entry.id);
        const index = SlidesTools.slide_index(deck, input["slide"]);
        const slide = deck.list_slides[index] as Slide;
        return { deck_id: deck.id, number: index + 1, slide_count: deck.list_slides.length, slide: SlidesTools.slide_out(slide, true) };
    }

    private async current_slide(): Promise<ToolResult> {
        const shown = await this.repository.shown();
        const entry = shown === undefined ? undefined : this.repository.library().list_entries.find((candidate: DeckEntry) => candidate.id === shown.deck_id);
        if (shown === undefined || entry === undefined) {
            return { summary: "The Slides page shows no deck", shown: null };
        }
        const deck = await this.repository.deck(entry.id);
        const index = deck.list_slides.findIndex((slide: Slide) => slide.id === shown.slide_id);
        const slide = index === -1 ? undefined : deck.list_slides[index];
        return {
            shown: {
                deck_id: deck.id,
                deck_title: deck.title,
                slide_count: deck.list_slides.length,
                number: index === -1 ? null : index + 1,
                is_presenting: shown.is_presenting,
                shown_at: shown.shown_at,
            },
            slide: slide === undefined ? null : SlidesTools.slide_out(slide, true),
        };
    }

    private async create_deck(input: JsonObject): Promise<ToolResult> {
        const now = this.repository.now();
        const group_text = SlidesTools.optional_string(input, "group");
        const group = group_text === undefined ? undefined : this.require_group(group_text);
        let deck = SlidesModel.empty_deck(SlidesTools.string(input, "title"), now);
        deck.theme = {
            accent: SlidesTools.optional_choice<AccentName>(input, "accent", SlidesModel.LIST_ACCENTS) ?? deck.theme.accent,
            typeface: SlidesTools.optional_choice<TypefaceName>(input, "typeface", SlidesModel.LIST_TYPEFACES) ?? deck.theme.typeface,
            css: SlidesTools.text(input, "css", SlidesModel.CSS_MAX) ?? "",
        };
        const list_inputs = SlidesTools.objects(input, "slides");
        if (list_inputs.length > SlidesTools.CREATE_SLIDE_MAX) {
            throw new InvalidParamsError(`create_deck takes at most ${SlidesTools.CREATE_SLIDE_MAX} slides; add the rest with add_slide`);
        }
        for (const slide_input of list_inputs) {
            const slide = SlidesTools.slide_from(slide_input, SlidesModel.blank_slide(SlidesTools.layout_of(slide_input)));
            deck = SlidesModel.apply_deck(deck, { kind: "add_slide", slide, index: deck.list_slides.length }, now);
        }
        deck.revision = 0;
        await this.repository.run({ kind: "create_deck", deck, group_id: group?.id ?? null });
        const first = deck.list_slides[0];
        return {
            summary: `Made the deck “${deck.title}” with ${SlidesTools.count_text(deck.list_slides.length, "slide")}${group === undefined ? "" : ` in ${group.name}`}`,
            deck_id: deck.id,
            slide_ids: deck.list_slides.map((slide: Slide) => slide.id),
            undo: { tool: "delete_deck", input: { deck: deck.id } },
            open: { state: SlidesTools.open_state(deck.id, first?.id ?? null) },
        };
    }

    private async rename_deck(input: JsonObject): Promise<ToolResult> {
        const entry = this.require_entry(SlidesTools.string(input, "deck"));
        const title = SlidesTools.string(input, "title");
        await this.repository.run({ kind: "deck", deck_id: entry.id, op: { kind: "rename_deck", title } });
        return {
            summary: `Renamed “${entry.title}” to “${SlidesModel.clean_title(title)}”`,
            undo: { tool: "rename_deck", input: { deck: entry.id, title: entry.title } },
            open: { state: SlidesTools.open_state(entry.id, null) },
        };
    }

    private async set_theme(input: JsonObject): Promise<ToolResult> {
        const entry = this.require_entry(SlidesTools.string(input, "deck"));
        const deck = await this.repository.deck(entry.id);
        const accent = SlidesTools.optional_choice<AccentName>(input, "accent", SlidesModel.LIST_ACCENTS);
        const typeface = SlidesTools.optional_choice<TypefaceName>(input, "typeface", SlidesModel.LIST_TYPEFACES);
        const css = SlidesTools.text(input, "css", SlidesModel.CSS_MAX);
        if (accent === undefined && typeface === undefined && css === undefined) {
            throw new InvalidParamsError("set_theme takes accent, typeface or css");
        }
        await this.repository.run({ kind: "deck", deck_id: entry.id, op: { kind: "set_theme", accent, typeface, css } });
        const list_changed = [
            accent === undefined ? "" : `the ${SlideTheme.map_accent_names[accent]} accent`,
            typeface === undefined ? "" : `${SlideTheme.map_typeface_names[typeface]} type`,
            css === undefined ? "" : "its own CSS",
        ].filter((part: string) => part !== "");
        return {
            summary: `Gave “${deck.title}” ${list_changed.join(", ")}`,
            undo: { tool: "set_theme", input: { deck: entry.id, accent: deck.theme.accent, typeface: deck.theme.typeface, css: deck.theme.css } },
            open: { state: SlidesTools.open_state(entry.id, null) },
        };
    }

    private async delete_deck(input: JsonObject): Promise<ToolResult> {
        const entry = this.require_entry(SlidesTools.string(input, "deck"));
        await this.repository.run({ kind: "delete_deck", deck_id: entry.id });
        return { summary: `Deleted the deck “${entry.title}”` };
    }

    private async archive_deck(input: JsonObject): Promise<ToolResult> {
        const entry = this.require_entry(SlidesTools.string(input, "deck"));
        if (entry.archived_at !== null) {
            return { summary: `“${entry.title}” is already in History` };
        }
        await this.repository.run({ kind: "library", op: { kind: "archive_deck", deck_id: entry.id } });
        return {
            summary: `Moved “${entry.title}” to History`,
            undo: { tool: "restore_deck", input: { deck: entry.id } },
        };
    }

    private async restore_deck(input: JsonObject): Promise<ToolResult> {
        const entry = this.require_entry(SlidesTools.string(input, "deck"));
        if (entry.archived_at === null) {
            return { summary: `“${entry.title}” is not in History` };
        }
        await this.repository.run({ kind: "library", op: { kind: "restore_deck", deck_id: entry.id } });
        return {
            summary: `Brought “${entry.title}” back from History`,
            undo: { tool: "archive_deck", input: { deck: entry.id } },
            open: { state: SlidesTools.open_state(entry.id, null) },
        };
    }

    private async add_slide(input: JsonObject): Promise<ToolResult> {
        const entry = this.require_entry(SlidesTools.string(input, "deck"));
        const deck = await this.repository.deck(entry.id);
        const slide_input = SlidesTools.object(input, "slide");
        const slide = SlidesTools.slide_from(slide_input, SlidesModel.blank_slide(SlidesTools.layout_of(slide_input)));
        const restore_id = SlidesTools.optional_string(slide_input, "id");
        if (restore_id !== undefined) {
            if (!/^[A-Za-z0-9_-]{1,80}$/.test(restore_id)) {
                throw new InvalidParamsError("slide.id is letters, digits, - and _");
            }
            slide.id = restore_id;
        }
        const index = SlidesTools.position(input, deck.list_slides.length);
        await this.repository.run({ kind: "deck", deck_id: entry.id, op: { kind: "add_slide", slide, index } });
        const number = Math.min(index, deck.list_slides.length) + 1;
        return {
            summary: `Added slide ${number}${slide.title.trim() === "" ? "" : `, “${slide.title.trim()}”,`} to “${deck.title}”`,
            slide_id: slide.id,
            number,
            undo: { tool: "delete_slide", input: { deck: entry.id, slide: slide.id } },
            open: { state: SlidesTools.open_state(entry.id, slide.id) },
        };
    }

    private async update_slide(input: JsonObject): Promise<ToolResult> {
        const entry = this.require_entry(SlidesTools.string(input, "deck"));
        const deck = await this.repository.deck(entry.id);
        const index = SlidesTools.slide_index(deck, input["slide"]);
        const before = deck.list_slides[index] as Slide;
        const list_changed = SlidesTools.LIST_SLIDE_FIELDS.filter((key: string) => input[key] !== undefined);
        if (list_changed.length === 0) {
            throw new InvalidParamsError("update_slide takes at least one of the slide's fields");
        }
        const after = SlidesTools.slide_from(input, before);
        await this.repository.run({ kind: "deck", deck_id: entry.id, op: { kind: "replace_slide", slide: after } });
        const before_out = SlidesTools.slide_out(before, true);
        const undo_input: JsonObject = { deck: entry.id, slide: before.id };
        for (const key of list_changed) {
            undo_input[key] = before_out[key] ?? null;
        }
        return {
            summary: `Changed slide ${index + 1} of “${deck.title}”`,
            changed: list_changed,
            undo: { tool: "update_slide", input: undo_input },
            open: { state: SlidesTools.open_state(entry.id, before.id) },
        };
    }

    private async move_slide(input: JsonObject): Promise<ToolResult> {
        const entry = this.require_entry(SlidesTools.string(input, "deck"));
        const deck = await this.repository.deck(entry.id);
        const index = SlidesTools.slide_index(deck, input["slide"]);
        const slide = deck.list_slides[index] as Slide;
        const target = SlidesTools.position(input, deck.list_slides.length - 1);
        await this.repository.run({ kind: "deck", deck_id: entry.id, op: { kind: "move_slide", slide_id: slide.id, index: target } });
        return {
            summary: `Moved slide ${index + 1} of “${deck.title}” to ${Math.min(target, deck.list_slides.length - 1) + 1}`,
            undo: { tool: "move_slide", input: { deck: entry.id, slide: slide.id, position: index + 1 } },
            open: { state: SlidesTools.open_state(entry.id, slide.id) },
        };
    }

    private async delete_slide(input: JsonObject): Promise<ToolResult> {
        const entry = this.require_entry(SlidesTools.string(input, "deck"));
        const deck = await this.repository.deck(entry.id);
        const index = SlidesTools.slide_index(deck, input["slide"]);
        const slide = deck.list_slides[index] as Slide;
        await this.repository.run({ kind: "deck", deck_id: entry.id, op: { kind: "delete_slide", slide_id: slide.id } });
        return {
            summary: `Deleted slide ${index + 1} of “${deck.title}”`,
            undo: { tool: "add_slide", input: { deck: entry.id, position: index + 1, slide: { id: slide.id, ...SlidesTools.slide_out(slide, true) } } },
            open: { state: SlidesTools.open_state(entry.id, deck.list_slides[index + 1]?.id ?? deck.list_slides[index - 1]?.id ?? null) },
        };
    }

    private async add_asset(input: JsonObject): Promise<ToolResult> {
        const entry = this.require_entry(SlidesTools.string(input, "deck"));
        const deck = await this.repository.deck(entry.id);
        const name = SlidesTools.string(input, "name").trim().slice(0, SlidesModel.TITLE_MAX);
        const svg = SlidesTools.optional_string(input, "svg");
        const given = SlidesTools.optional_string(input, "data_url");
        if ((svg === undefined) === (given === undefined)) {
            throw new InvalidParamsError("add_asset takes svg or data_url, one of them");
        }
        const image = await AssetImage.prepare(svg !== undefined ? AssetImage.svg_data_url(svg) : given ?? "");
        const asset: DeckAsset = {
            id: SlidesModel.new_id("a"),
            name,
            mime: image.mime,
            width: image.width,
            height: image.height,
            bytes: image.data_url.length,
            added_at: this.repository.now().toISOString(),
        };
        if (deck.list_assets.length >= SlidesModel.ASSET_MAX_COUNT) {
            throw new InvalidParamsError(`a deck keeps at most ${SlidesModel.ASSET_MAX_COUNT} pictures`);
        }
        await this.repository.write_asset(deck.id, asset.id, image.data_url);
        await this.repository.run({ kind: "deck", deck_id: entry.id, op: { kind: "add_asset", asset } });
        return {
            summary: `Added the picture “${name}” to “${deck.title}”`,
            asset_id: asset.id,
            width: asset.width,
            height: asset.height,
            use: `image: "${asset.id}" on an image slide, or url(asset:${asset.id}) and src="asset:${asset.id}" in a slide's own css and html`,
            undo: { tool: "remove_asset", input: { deck: entry.id, asset: asset.id } },
        };
    }

    private async remove_asset(input: JsonObject): Promise<ToolResult> {
        const entry = this.require_entry(SlidesTools.string(input, "deck"));
        const deck = await this.repository.deck(entry.id);
        const asset = SlidesTools.require_asset(deck, SlidesTools.string(input, "asset"));
        await this.repository.run({ kind: "deck", deck_id: entry.id, op: { kind: "remove_asset", asset_id: asset.id } });
        return { summary: `Removed the picture “${asset.name}” from “${deck.title}”` };
    }

    private list_groups(): ToolResult {
        const library = this.repository.library();
        return { groups: library.list_groups.map((group: DeckGroup) => SlidesTools.group_out(library, group)) };
    }

    private async create_group(input: JsonObject): Promise<ToolResult> {
        const name = SlidesTools.string(input, "name");
        const restore_id = SlidesTools.optional_string(input, "id");
        const group: DeckGroup = {
            id: restore_id ?? SlidesModel.new_id("g"),
            name,
            is_collapsed: false,
            created_at: this.repository.now().toISOString(),
        };
        if (this.repository.library().list_groups.some((candidate: DeckGroup) => candidate.id === group.id)) {
            throw new InvalidParamsError(`there is already a group ${group.id}`);
        }
        await this.repository.run({ kind: "library", op: { kind: "create_group", group } });
        const list_deck_ids = SlidesTools.strings(input, "decks").map((deck_text: string) => this.require_entry(deck_text).id);
        for (const deck_id of list_deck_ids) {
            await this.repository.run({ kind: "library", op: { kind: "move_deck", deck_id, group_id: group.id, index: null } });
        }
        return {
            summary: `Made the group ${name.trim()}${list_deck_ids.length === 0 ? "" : ` with ${SlidesTools.count_text(list_deck_ids.length, "deck")}`}`,
            group_id: group.id,
            undo: { tool: "delete_group", input: { group: group.id } },
        };
    }

    private async rename_group(input: JsonObject): Promise<ToolResult> {
        const group = this.require_group(SlidesTools.string(input, "group"));
        const name = SlidesTools.string(input, "name");
        await this.repository.run({ kind: "library", op: { kind: "rename_group", group_id: group.id, name } });
        return {
            summary: `Renamed the group ${group.name} to ${name.trim()}`,
            undo: { tool: "rename_group", input: { group: group.id, name: group.name } },
        };
    }

    private async delete_group(input: JsonObject): Promise<ToolResult> {
        const library = this.repository.library();
        const group = this.require_group(SlidesTools.string(input, "group"));
        const list_deck_ids = library.list_entries.filter((entry: DeckEntry) => entry.group_id === group.id).map((entry: DeckEntry) => entry.id);
        await this.repository.run({ kind: "library", op: { kind: "delete_group", group_id: group.id } });
        return {
            summary: `Deleted the group ${group.name}${list_deck_ids.length === 0 ? "" : `; its ${SlidesTools.count_text(list_deck_ids.length, "deck")} stay in the list`}`,
            undo: { tool: "create_group", input: { id: group.id, name: group.name, decks: list_deck_ids } },
        };
    }

    private async move_deck(input: JsonObject): Promise<ToolResult> {
        const library = this.repository.library();
        const entry = this.require_entry(SlidesTools.string(input, "deck"));
        const group_value = input["group"];
        let group: DeckGroup | undefined;
        if (typeof group_value === "string" && group_value.trim() !== "") {
            group = this.require_group(group_value);
        } else if (group_value !== null && group_value !== undefined && group_value !== "") {
            throw new InvalidParamsError("group is a group's id or name, or null for no group");
        }
        const list_siblings = library.list_entries.filter((candidate: DeckEntry) => candidate.group_id === entry.group_id && candidate.archived_at === null);
        const old_position = list_siblings.findIndex((candidate: DeckEntry) => candidate.id === entry.id) + 1;
        const position = input["position"];
        const index = typeof position === "number" && Number.isInteger(position) && position >= 1 ? position - 1 : null;
        await this.repository.run({ kind: "library", op: { kind: "move_deck", deck_id: entry.id, group_id: group?.id ?? null, index } });
        const previous_group = entry.group_id === null ? undefined : library.list_groups.find((candidate: DeckGroup) => candidate.id === entry.group_id);
        const undo_input: JsonObject = { deck: entry.id, group: previous_group?.id ?? null };
        if (old_position > 0) {
            undo_input["position"] = old_position;
        }
        return {
            summary: group === undefined ? `Took “${entry.title}” out of its group` : `Moved “${entry.title}” into ${group.name}`,
            undo: { tool: "move_deck", input: undo_input },
        };
    }

    private require_entry(text: string): DeckEntry {
        const library = this.repository.library();
        const by_id = library.list_entries.find((entry: DeckEntry) => entry.id === text);
        if (by_id !== undefined) {
            return by_id;
        }
        const wanted = text.trim().toLowerCase();
        const list_matches = library.list_entries.filter((entry: DeckEntry) => entry.title.trim().toLowerCase() === wanted);
        const first = list_matches[0];
        if (list_matches.length > 1) {
            throw new InvalidParamsError(`${list_matches.length} decks are called “${text}”; name one by its id from list_decks`);
        }
        if (first === undefined) {
            throw new InvalidParamsError(`there is no deck “${text}”; list_decks and list_archived show every deck's id`);
        }
        return first;
    }

    private require_group(text: string): DeckGroup {
        const library = this.repository.library();
        const wanted = text.trim().toLowerCase();
        const group = library.list_groups.find((candidate: DeckGroup) => candidate.id === text)
            ?? library.list_groups.find((candidate: DeckGroup) => candidate.name.trim().toLowerCase() === wanted);
        if (group === undefined) {
            throw new InvalidParamsError(`there is no group “${text}”; list_groups shows them`);
        }
        return group;
    }

    /**
     * Read a slide in wire form onto a slide: the fields given replace the slide's, the rest stay.
     *
     * @param input - the slide's fields in wire form
     * @param base - the slide they change
     * @returns the changed slide
     * @throws InvalidParamsError when a field is malformed or too long
     */
    static slide_from(input: JsonObject, base: Slide): Slide {
        const slide: Slide = structuredClone(base);
        const layout = SlidesTools.optional_choice<LayoutName>(input, "layout", SlidesModel.LIST_LAYOUTS);
        if (layout !== undefined) {
            slide.layout = layout;
        }
        slide.title = SlidesTools.text(input, "title", SlidesModel.TITLE_MAX) ?? slide.title;
        slide.subtitle = SlidesTools.text(input, "subtitle", SlidesModel.TEXT_MAX) ?? slide.subtitle;
        slide.body = SlidesTools.text(input, "body", SlidesModel.TEXT_MAX) ?? slide.body;
        slide.number = SlidesTools.text(input, "number", SlidesModel.TITLE_MAX) ?? slide.number;
        slide.label = SlidesTools.text(input, "label", SlidesModel.TEXT_MAX) ?? slide.label;
        slide.caption = SlidesTools.text(input, "caption", SlidesModel.TEXT_MAX) ?? slide.caption;
        slide.quote = SlidesTools.text(input, "quote", SlidesModel.TEXT_MAX) ?? slide.quote;
        slide.attribution = SlidesTools.text(input, "attribution", SlidesModel.TITLE_MAX) ?? slide.attribution;
        slide.code = SlidesTools.text(input, "code", SlidesModel.CODE_MAX) ?? slide.code;
        slide.language = SlidesTools.text(input, "language", SlidesModel.TITLE_MAX) ?? slide.language;
        slide.html = SlidesTools.text(input, "html", SlidesModel.HTML_MAX) ?? slide.html;
        slide.css = SlidesTools.text(input, "css", SlidesModel.CSS_MAX) ?? slide.css;
        slide.js = SlidesTools.text(input, "js", SlidesModel.JS_MAX) ?? slide.js;
        slide.notes = SlidesTools.text(input, "notes", SlidesModel.NOTES_MAX) ?? slide.notes;
        if (input["bullets"] !== undefined) {
            slide.list_bullets = SlidesTools.bullets(input["bullets"], "bullets", SlidesModel.BULLET_MAX_COUNT);
        }
        if (input["columns"] !== undefined) {
            slide.list_columns = SlidesTools.columns(input["columns"]);
        }
        if (input["chart"] !== undefined) {
            slide.chart = input["chart"] === null ? null : SlidesTools.chart(input["chart"]);
        }
        if (input["image"] !== undefined) {
            const image = input["image"];
            if (image !== null && typeof image !== "string") {
                throw new InvalidParamsError("image is a picture's asset id from add_asset, or null");
            }
            slide.image = image === null || image.trim() === "" ? null : image;
        }
        slide.image_fit = SlidesTools.optional_choice<ImageFit>(input, "image_fit", ["cover", "contain"]) ?? slide.image_fit;
        slide.image_side = SlidesTools.optional_choice<ImageSide>(input, "image_side", ["full", "left", "right"]) ?? slide.image_side;
        slide.transition = SlidesTools.optional_choice<TransitionName>(input, "transition", SlidesModel.LIST_TRANSITIONS) ?? slide.transition;
        if (input["accent"] !== undefined) {
            if (typeof input["accent"] !== "boolean") {
                throw new InvalidParamsError("accent is true or false");
            }
            slide.is_accent = input["accent"];
        }
        return slide;
    }

    /**
     * A slide in wire form, as the tools return it and as `update_slide` takes it back.
     *
     * @param slide - the slide
     * @param is_full - whether its own markup, CSS and script are given whole, or cut for an outline
     * @returns the slide's fields, empty ones left out
     */
    static slide_out(slide: Slide, is_full: boolean): JsonObject {
        const cut = (text: string): string => (is_full || text.length <= SlidesTools.OUTLINE_CODE_MAX ? text : `${text.slice(0, SlidesTools.OUTLINE_CODE_MAX)}… (cut; read_slide gives it whole)`);
        const out: JsonObject = { id: slide.id, layout: slide.layout };
        const list_texts: [string, string][] = [
            ["title", slide.title],
            ["subtitle", slide.subtitle],
            ["body", slide.body],
            ["number", slide.number],
            ["label", slide.label],
            ["caption", slide.caption],
            ["quote", slide.quote],
            ["attribution", slide.attribution],
            ["code", slide.code],
            ["language", slide.language],
            ["html", cut(slide.html)],
            ["css", cut(slide.css)],
            ["js", cut(slide.js)],
            ["notes", slide.notes],
        ];
        for (const [key, value] of list_texts) {
            if (value !== "") {
                out[key] = value;
            }
        }
        if (slide.list_bullets.length > 0) {
            out["bullets"] = [...slide.list_bullets];
        }
        if (slide.list_columns.length > 0) {
            out["columns"] = slide.list_columns.map((column: SlideColumn) => ({ heading: column.heading, body: column.body, bullets: [...column.list_bullets] }));
        }
        if (slide.chart !== null) {
            const chart = slide.chart;
            out["chart"] = {
                kind: chart.kind,
                labels: [...chart.list_labels],
                series: chart.list_series.map((series: ChartSeries) => ({ name: series.name, values: [...series.list_values] })),
                prefix: chart.unit_prefix,
                suffix: chart.unit_suffix,
                highlight: chart.highlight === null ? null : chart.list_labels[chart.highlight] ?? null,
            };
        }
        if (slide.image !== null) {
            out["image"] = slide.image;
            out["image_fit"] = slide.image_fit;
            out["image_side"] = slide.image_side;
        }
        out["transition"] = slide.transition;
        if (slide.is_accent) {
            out["accent"] = true;
        }
        return out;
    }

    private static deck_out(library: Library, entry: DeckEntry, deck: Deck): JsonObject {
        return {
            ...SlidesTools.entry_out(library, entry),
            theme: { accent: deck.theme.accent, typeface: deck.theme.typeface, css: deck.theme.css },
            assets: deck.list_assets.map((asset: DeckAsset) => ({ id: asset.id, name: asset.name, mime: asset.mime, width: asset.width, height: asset.height })),
        };
    }

    private static entry_out(library: Library, entry: DeckEntry): JsonObject {
        const group = entry.group_id === null ? undefined : library.list_groups.find((candidate: DeckGroup) => candidate.id === entry.group_id);
        return {
            id: entry.id,
            title: entry.title,
            slide_count: entry.slide_count,
            group: group === undefined ? null : { id: group.id, name: group.name },
            archived_at: entry.archived_at,
            updated_at: entry.updated_at,
        };
    }

    private static group_out(library: Library, group: DeckGroup): JsonObject {
        return {
            id: group.id,
            name: group.name,
            deck_count: library.list_entries.filter((entry: DeckEntry) => entry.group_id === group.id && entry.archived_at === null).length,
        };
    }

    private static open_state(deck_id: string, slide_id: string | null): JsonValue {
        return { deck_id, slide_id };
    }

    private static layout_of(input: JsonObject): LayoutName {
        return SlidesTools.optional_choice<LayoutName>(input, "layout", SlidesModel.LIST_LAYOUTS) ?? (typeof input["html"] === "string" && input["html"] !== "" ? "custom" : "bullets");
    }

    private static slide_index(deck: Deck, raw: JsonValue | undefined): number {
        if (typeof raw === "string" && raw.trim() !== "") {
            const by_id = deck.list_slides.findIndex((slide: Slide) => slide.id === raw);
            if (by_id !== -1) {
                return by_id;
            }
            if (/^\d+$/.test(raw.trim())) {
                return SlidesTools.slide_number(deck, Number(raw.trim()));
            }
            throw new InvalidParamsError(`“${deck.title}” has no slide ${raw}; read_deck shows the slides' ids`);
        }
        if (typeof raw === "number" && Number.isInteger(raw)) {
            return SlidesTools.slide_number(deck, raw);
        }
        throw new InvalidParamsError("slide is a slide's id, or its number from 1");
    }

    private static slide_number(deck: Deck, number: number): number {
        if (number < 1 || number > deck.list_slides.length) {
            throw new InvalidParamsError(`“${deck.title}” has slides 1 to ${deck.list_slides.length}`);
        }
        return number - 1;
    }

    private static position(input: JsonObject, fallback: number): number {
        const position = input["position"];
        if (position === undefined || position === null) {
            return fallback;
        }
        if (typeof position !== "number" || !Number.isInteger(position) || position < 1) {
            throw new InvalidParamsError("position is a slide number from 1");
        }
        return position - 1;
    }

    private static require_asset(deck: Deck, text: string): DeckAsset {
        const asset = deck.list_assets.find((candidate: DeckAsset) => candidate.id === text)
            ?? deck.list_assets.find((candidate: DeckAsset) => candidate.name === text);
        if (asset === undefined) {
            throw new InvalidParamsError(`“${deck.title}” has no picture ${text}`);
        }
        return asset;
    }

    private static chart(raw: JsonValue): ChartSpec {
        if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
            throw new InvalidParamsError("chart is an object with kind, labels and series");
        }
        const kind = SlidesTools.optional_choice<ChartKind>(raw, "kind", SlidesModel.LIST_CHART_KINDS) ?? "column";
        const list_labels = SlidesTools.bullets(raw["labels"] ?? [], "chart.labels", SlidesModel.CHART_LABEL_MAX_COUNT);
        if (list_labels.length === 0 || list_labels.length > SlidesModel.CHART_LABEL_MAX_COUNT) {
            throw new InvalidParamsError(`chart.labels holds 1 to ${SlidesModel.CHART_LABEL_MAX_COUNT} labels`);
        }
        const series_raw = raw["series"];
        if (!Array.isArray(series_raw) || series_raw.length === 0 || series_raw.length > SlidesModel.CHART_SERIES_MAX_COUNT) {
            throw new InvalidParamsError(`chart.series holds 1 to ${SlidesModel.CHART_SERIES_MAX_COUNT} series`);
        }
        const list_series = series_raw.map((series: JsonValue, index: number): ChartSeries => {
            if (typeof series !== "object" || series === null || Array.isArray(series)) {
                throw new InvalidParamsError("each of chart.series is { name, values }");
            }
            const values = series["values"];
            if (!Array.isArray(values) || values.some((value: JsonValue) => typeof value !== "number" || !Number.isFinite(value))) {
                throw new InvalidParamsError("chart.series[].values is a list of numbers, one per label");
            }
            if (values.length !== list_labels.length) {
                throw new InvalidParamsError(`chart.series[${index}].values has ${values.length} numbers for ${list_labels.length} labels`);
            }
            const name = series["name"];
            return { name: typeof name === "string" ? name.slice(0, SlidesModel.TITLE_MAX) : `Series ${index + 1}`, list_values: values.filter((value: JsonValue): value is number => typeof value === "number") };
        });
        const highlight_raw = raw["highlight"];
        let highlight: number | null = null;
        if (typeof highlight_raw === "string" && highlight_raw !== "") {
            highlight = list_labels.indexOf(highlight_raw);
            if (highlight === -1) {
                throw new InvalidParamsError(`chart.highlight names a label; ${highlight_raw} is not one`);
            }
        } else if (typeof highlight_raw === "number" && Number.isInteger(highlight_raw) && highlight_raw >= 0 && highlight_raw < list_labels.length) {
            highlight = highlight_raw;
        }
        return {
            kind,
            list_labels,
            list_series,
            unit_prefix: SlidesTools.text(raw, "prefix", 8) ?? "",
            unit_suffix: SlidesTools.text(raw, "suffix", 8) ?? "",
            highlight,
        };
    }

    private static columns(raw: JsonValue): SlideColumn[] {
        if (!Array.isArray(raw) || raw.length > SlidesModel.COLUMN_MAX_COUNT) {
            throw new InvalidParamsError(`columns is a list of at most ${SlidesModel.COLUMN_MAX_COUNT} columns`);
        }
        return raw.map((column: JsonValue): SlideColumn => {
            if (typeof column !== "object" || column === null || Array.isArray(column)) {
                throw new InvalidParamsError("each column is { heading, body, bullets }");
            }
            return {
                heading: SlidesTools.text(column, "heading", SlidesModel.TITLE_MAX) ?? "",
                body: SlidesTools.text(column, "body", SlidesModel.TEXT_MAX) ?? "",
                list_bullets: SlidesTools.bullets(column["bullets"] ?? [], "columns[].bullets", SlidesModel.BULLET_MAX_COUNT),
            };
        });
    }

    private static bullets(raw: JsonValue, what: string, max_count: number): string[] {
        if (!Array.isArray(raw) || raw.some((item: JsonValue) => typeof item !== "string")) {
            throw new InvalidParamsError(`${what} is a list of text`);
        }
        if (raw.length > max_count) {
            throw new InvalidParamsError(`${what} holds at most ${max_count} items`);
        }
        return raw.filter((item: JsonValue): item is string => typeof item === "string").map((item: string) => {
            if (item.length > SlidesModel.TEXT_MAX) {
                throw new InvalidParamsError(`an item of ${what} is longer than ${SlidesModel.TEXT_MAX} characters`);
            }
            return item;
        });
    }

    private static text(input: JsonObject, key: string, max: number): string | undefined {
        const value = input[key];
        if (value === undefined) {
            return undefined;
        }
        if (value === null) {
            return "";
        }
        if (typeof value !== "string") {
            throw new InvalidParamsError(`${key} is text`);
        }
        if (value.length > max) {
            throw new InvalidParamsError(`${key} is longer than ${max} characters`);
        }
        return value;
    }

    private static string(input: JsonObject, key: string): string {
        const value = input[key];
        if (typeof value !== "string" || value.trim() === "") {
            throw new InvalidParamsError(`${key} is required, as text`);
        }
        return value;
    }

    private static optional_string(input: JsonObject, key: string): string | undefined {
        const value = input[key];
        if (value === undefined || value === null) {
            return undefined;
        }
        if (typeof value !== "string") {
            throw new InvalidParamsError(`${key} is text`);
        }
        return value.trim() === "" ? undefined : value;
    }

    private static strings(input: JsonObject, key: string): string[] {
        const value = input[key];
        if (value === undefined || value === null) {
            return [];
        }
        if (!Array.isArray(value) || value.some((item: JsonValue) => typeof item !== "string")) {
            throw new InvalidParamsError(`${key} is a list of text`);
        }
        return value.filter((item: JsonValue): item is string => typeof item === "string");
    }

    private static object(input: JsonObject, key: string): JsonObject {
        const value = input[key];
        if (typeof value !== "object" || value === null || Array.isArray(value)) {
            throw new InvalidParamsError(`${key} is required, as an object`);
        }
        return value;
    }

    private static objects(input: JsonObject, key: string): JsonObject[] {
        const value = input[key];
        if (value === undefined || value === null) {
            return [];
        }
        if (!Array.isArray(value)) {
            throw new InvalidParamsError(`${key} is a list of objects`);
        }
        return value.map((item: JsonValue) => {
            if (typeof item !== "object" || item === null || Array.isArray(item)) {
                throw new InvalidParamsError(`each of ${key} is an object`);
            }
            return item;
        });
    }

    private static optional_choice<T extends string>(input: JsonObject, key: string, list_choices: readonly T[]): T | undefined {
        const value = input[key];
        if (value === undefined || value === null) {
            return undefined;
        }
        const choice = list_choices.find((candidate: T) => candidate === value);
        if (choice === undefined) {
            throw new InvalidParamsError(`${key} is one of ${list_choices.join(", ")}`);
        }
        return choice;
    }

    private static count_text(count: number, noun: string): string {
        return `${count} ${noun}${count === 1 ? "" : "s"}`;
    }
}
