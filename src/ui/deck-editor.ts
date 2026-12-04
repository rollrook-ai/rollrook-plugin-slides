import { ui } from "@rollrook-ai/sdk";
import { AssetImage } from "../asset-image.js";
import type { AccentName, DeckAsset, Slide, TypefaceName } from "../deck-model.js";
import { SlidesModel } from "../deck-model.js";
import { SlideKeys } from "../slide-keys.js";
import { SlideTheme } from "../slide-theme.js";
import { Dom } from "./dom.js";
import { Icons } from "./icons.js";
import { Menu } from "./menu.js";
import type { MenuEntry } from "./menu.js";
import type { SlidesBoard } from "./slides-board.js";
import { SlideFrame } from "./slide-frame.js";

/** A slide's thumbnail in the rail: its element and the frame drawing it. */
export interface SlideThumb {
    element: HTMLElement;
    frame: SlideFrame;
}

/**
 * The open deck: a header with its title, theme, export and Present; the
 * slides as a rail of thumbnails, reordered by dragging; the selected slide
 * large, playing its entrance; and its speaker notes under it.
 */
export class DeckEditor {
    static readonly NOTES_DELAY_MS = 500;

    static readonly DRAG_THRESHOLD = 5;

    static readonly MOVE_MS = 240;

    private readonly board: SlidesBoard;
    private readonly on_export: () => void;
    private readonly title = Dom.element("button", "deck-name");
    private readonly theme_button = Dom.icon_button(Icons.PALETTE, "Theme", "icon-button");
    private readonly export_button = Dom.icon_button(Icons.FILE_DOWN, "Export as PDF", "icon-button");
    private readonly picture_button = Dom.icon_button(Icons.IMAGE, "Add a picture slide", "icon-button");
    private readonly present_button = Dom.element("button", "rr-primary present-button");
    private readonly rail = Dom.element("div", "slide-rail");
    private readonly stage = Dom.element("div", "stage");
    private readonly stage_box = Dom.element("div", "stage-box");
    private readonly stage_frame = new SlideFrame("stage-frame", "The selected slide");
    private readonly counter = Dom.element("span", "stage-counter");
    private readonly notes = Dom.element("textarea", "notes-input");
    private readonly empty = Dom.element("div", "editor-empty");
    private readonly body = Dom.element("div", "editor-body");
    private readonly file_input = Dom.element("input", "file-input");
    private readonly map_thumbs = new Map<string, SlideThumb>();
    private readonly observer: IntersectionObserver;
    private readonly set_visible = new Set<string>();
    private notes_timer: ReturnType<typeof setTimeout> | undefined = undefined;
    private notes_slide_id: string | null = null;
    private notes_deck_id: string | null = null;
    private is_notes_edited = false;
    private shown_slide_id: string | null = null;
    private dragging_slide_id: string | null = null;

    /**
     * @param board - the page's state
     * @param host - where the editor goes
     * @param on_export - called when the user asks for a PDF
     */
    constructor(board: SlidesBoard, host: HTMLElement, on_export: () => void) {
        this.board = board;
        this.on_export = on_export;
        host.classList.add("editor");
        const header = Dom.element("header", "editor-header");
        const list_toggle = Dom.icon_button(Icons.PANEL_LEFT, "Show or hide the decks", "icon-button list-toggle");
        list_toggle.addEventListener("click", () => board.show_list(!board.is_list_open));
        this.title.type = "button";
        this.title.title = "Rename";
        this.title.addEventListener("click", () => this.rename());
        this.theme_button.addEventListener("click", () => Menu.open({ element: this.theme_button }, this.theme_menu()));
        this.export_button.addEventListener("click", () => this.on_export());
        this.picture_button.addEventListener("click", () => this.file_input.click());
        this.present_button.type = "button";
        this.present_button.append(Dom.icon(Icons.PLAY, "toolbar-icon"), Dom.element("span", "", "Present"));
        this.present_button.addEventListener("click", () => board.present(true));
        this.file_input.type = "file";
        this.file_input.accept = "image/png,image/jpeg,image/gif,image/webp,image/svg+xml";
        this.file_input.hidden = true;
        this.file_input.addEventListener("change", () => {
            this.add_picture().catch((err: unknown) => {
                ui.toast(err instanceof Error ? err.message : String(err)).catch(() => undefined);
            });
        });
        header.append(list_toggle, this.title, Dom.element("span", "rr-grow"), this.picture_button, this.theme_button, this.export_button, this.present_button, this.file_input);
        this.stage_box.append(this.stage_frame.element, Dom.element("div", "stage-cover"));
        this.stage.append(this.stage_box);
        this.stage.addEventListener("dblclick", () => board.present(true));
        this.notes.placeholder = "Speaker notes";
        this.notes.setAttribute("aria-label", "Speaker notes");
        this.notes.rows = 1;
        this.notes.maxLength = SlidesModel.NOTES_MAX;
        this.notes.addEventListener("input", () => {
            Dom.fit(this.notes);
            this.is_notes_edited = true;
            this.notes_changed();
        });
        this.notes.addEventListener("blur", () => this.save_notes());
        const notes_bar = Dom.element("div", "notes-bar");
        notes_bar.append(Dom.icon(Icons.NOTES, "notes-icon"), this.notes, this.counter);
        const main = Dom.element("div", "stage-column");
        main.append(this.stage, notes_bar);
        this.rail.setAttribute("aria-label", "Slides");
        this.body.append(this.rail, main);
        this.empty.append(Dom.icon(Icons.SLIDES, "empty-icon"), Dom.element("p", "empty-text", "Ask the assistant for a deck, or start one with the plus button."));
        host.append(header, this.body, this.empty);
        this.observer = new IntersectionObserver((list_entries: IntersectionObserverEntry[]) => this.seen(list_entries), { root: this.rail, rootMargin: "200px 0px" });
        new ResizeObserver(() => this.fit_stage()).observe(this.stage);
        document.addEventListener("keydown", (event: KeyboardEvent) => this.key(event));
    }

    /** Draw the open deck as it is now. */
    render(): void {
        const deck = this.board.deck;
        this.empty.hidden = deck !== undefined || this.board.deck_id !== null;
        this.body.hidden = deck === undefined;
        this.title.hidden = deck === undefined;
        for (const button of [this.theme_button, this.export_button, this.picture_button, this.present_button]) {
            button.disabled = deck === undefined || (button !== this.theme_button && button !== this.picture_button && deck.list_slides.length === 0);
        }
        if (deck === undefined) {
            this.title.textContent = "";
            return;
        }
        this.title.textContent = deck.title;
        const set_ids = new Set(deck.list_slides.map((slide: Slide) => slide.id));
        for (const [slide_id, thumb] of this.map_thumbs) {
            if (!set_ids.has(slide_id) || thumb.element.dataset["deckId"] !== deck.id) {
                this.observer.unobserve(thumb.element);
                thumb.frame.release();
                thumb.element.remove();
                this.map_thumbs.delete(slide_id);
                this.set_visible.delete(slide_id);
            }
        }
        const map_before = new Map<HTMLElement, number>();
        for (const thumb of this.map_thumbs.values()) {
            map_before.set(thumb.element, thumb.element.getBoundingClientRect().top);
        }
        const current = this.board.slide;
        deck.list_slides.forEach((slide: Slide, index: number) => {
            const thumb = this.thumb(slide, deck.id);
            thumb.element.classList.toggle("is-current", slide.id === current?.id);
            const number = thumb.element.querySelector<HTMLElement>(".thumb-number");
            if (number !== null) {
                number.textContent = String(index + 1);
            }
            if (this.rail.children[index] !== thumb.element) {
                this.rail.insertBefore(thumb.element, this.rail.children[index] ?? null);
            }
            if (this.set_visible.has(slide.id)) {
                thumb.frame.show({ theme: deck.theme, slide, map_assets: this.board.client.assets, is_still: true });
            }
        });
        if (!Dom.is_reduced_motion()) {
            for (const [element, top] of map_before) {
                const delta = top - element.getBoundingClientRect().top;
                if (Math.abs(delta) >= 1 && !element.classList.contains("is-dragging")) {
                    element.animate([{ transform: `translateY(${delta}px)` }, { transform: "none" }], { duration: DeckEditor.MOVE_MS, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" });
                }
            }
        }
        if (current !== undefined) {
            this.stage_frame.show({ theme: deck.theme, slide: current, map_assets: this.board.client.assets, is_still: false });
            if (this.shown_slide_id !== current.id) {
                this.shown_slide_id = current.id;
                this.stage_box.classList.remove("is-entering");
                void this.stage_box.offsetWidth;
                this.stage_box.classList.add("is-entering");
                this.current_thumb()?.scrollIntoView({ block: "nearest", behavior: Dom.is_reduced_motion() ? "auto" : "smooth" });
            }
            if (this.notes_slide_id !== current.id || this.notes_deck_id !== deck.id) {
                this.save_notes();
                this.notes_slide_id = current.id;
                this.notes_deck_id = deck.id;
                this.show_notes(current.notes);
            } else if (!this.is_notes_edited && this.notes.value !== current.notes) {
                this.show_notes(current.notes);
            }
            this.counter.textContent = `${this.board.slide_index + 1} of ${deck.list_slides.length}`;
        }
        this.stage.hidden = current === undefined;
    }

    private thumb(slide: Slide, deck_id: string): SlideThumb {
        const found = this.map_thumbs.get(slide.id);
        if (found !== undefined) {
            return found;
        }
        const element = Dom.element("div", "thumb");
        element.dataset["slideId"] = slide.id;
        element.dataset["deckId"] = deck_id;
        element.setAttribute("role", "button");
        element.tabIndex = 0;
        const frame = new SlideFrame("thumb-frame", `Slide ${slide.title}`);
        const screen = Dom.element("div", "thumb-screen");
        screen.append(frame.element, Dom.element("div", "thumb-cover"));
        element.append(Dom.element("span", "thumb-number"), screen);
        element.addEventListener("click", () => this.board.select_slide(slide.id));
        element.addEventListener("contextmenu", (event: MouseEvent) => {
            event.preventDefault();
            this.board.select_slide(slide.id);
            Menu.open({ x: event.clientX, y: event.clientY }, this.slide_menu(slide.id));
        });
        element.addEventListener("pointerdown", (event: PointerEvent) => this.press(event, slide.id, element));
        const thumb: SlideThumb = { element, frame };
        this.map_thumbs.set(slide.id, thumb);
        this.observer.observe(element);
        return thumb;
    }

    private seen(list_entries: IntersectionObserverEntry[]): void {
        let is_new = false;
        for (const entry of list_entries) {
            const slide_id = entry.target instanceof HTMLElement ? entry.target.dataset["slideId"] : undefined;
            if (entry.isIntersecting && slide_id !== undefined && !this.set_visible.has(slide_id)) {
                this.set_visible.add(slide_id);
                is_new = true;
            }
        }
        if (is_new) {
            this.render();
        }
    }

    private current_thumb(): HTMLElement | undefined {
        const slide_id = this.board.slide?.id;
        return slide_id === undefined ? undefined : this.map_thumbs.get(slide_id)?.element;
    }

    private fit_stage(): void {
        const rect = this.stage.getBoundingClientRect();
        const width = Math.min(rect.width, (rect.height * SlideTheme.WIDTH) / SlideTheme.HEIGHT);
        this.stage_box.style.width = `${Math.floor(width)}px`;
        this.stage_box.style.height = `${Math.floor((width * SlideTheme.HEIGHT) / SlideTheme.WIDTH)}px`;
    }

    private theme_menu(): MenuEntry[] {
        const deck = this.board.deck;
        if (deck === undefined) {
            return [];
        }
        const list_accents: MenuEntry[] = SlidesModel.LIST_ACCENTS.map((accent: AccentName): MenuEntry => ({
            kind: "item",
            label: SlideTheme.map_accent_names[accent],
            icon: `<span class="swatch-icon" style="background: ${SlideTheme.accent_color(accent, SlideFrame.scheme)}"></span>`,
            is_checked: deck.theme.accent === accent,
            action: () => this.board.client.send({ kind: "deck", deck_id: deck.id, op: { kind: "set_theme", accent } }),
        }));
        const list_typefaces: MenuEntry[] = SlidesModel.LIST_TYPEFACES.map((typeface: TypefaceName): MenuEntry => ({
            kind: "item",
            label: SlideTheme.map_typeface_names[typeface],
            icon: `<span class="type-icon type-${typeface}">Aa</span>`,
            is_checked: deck.theme.typeface === typeface,
            action: () => this.board.client.send({ kind: "deck", deck_id: deck.id, op: { kind: "set_theme", typeface } }),
        }));
        return [...list_accents, { kind: "separator" }, ...list_typefaces];
    }

    private slide_menu(slide_id: string): MenuEntry[] {
        const deck = this.board.deck;
        if (deck === undefined) {
            return [];
        }
        const index = deck.list_slides.findIndex((slide: Slide) => slide.id === slide_id);
        const slide = deck.list_slides[index];
        if (slide === undefined) {
            return [];
        }
        const send_move = (target: number): void => this.board.client.send({ kind: "deck", deck_id: deck.id, op: { kind: "move_slide", slide_id, index: target } });
        return [
            { kind: "item", label: "Present from here", icon: Icons.PLAY, action: () => this.board.present(true) },
            {
                kind: "item",
                label: "Duplicate",
                icon: Icons.COPY,
                action: () => {
                    const copy: Slide = { ...structuredClone(slide), id: SlidesModel.new_id("s") };
                    this.board.client.send({ kind: "deck", deck_id: deck.id, op: { kind: "add_slide", slide: copy, index: index + 1 } });
                    this.board.select_slide(copy.id);
                },
            },
            { kind: "separator" },
            ...(index > 0 ? [{ kind: "item", label: "Move up", action: () => send_move(index - 1) } as const] : []),
            ...(index < deck.list_slides.length - 1 ? [{ kind: "item", label: "Move down", action: () => send_move(index + 1) } as const] : []),
            { kind: "separator" },
            { kind: "item", label: "Delete slide", icon: Icons.TRASH, is_destructive: true, action: () => this.board.client.send({ kind: "deck", deck_id: deck.id, op: { kind: "delete_slide", slide_id } }) },
        ];
    }

    private rename(): void {
        const deck = this.board.deck;
        if (deck === undefined) {
            return;
        }
        const input = Dom.element("input", "inline-input deck-name-input");
        input.value = deck.title;
        input.maxLength = SlidesModel.TITLE_MAX;
        input.setAttribute("aria-label", "Deck name");
        this.title.replaceWith(input);
        input.focus();
        input.select();
        let is_done = false;
        const finish = (is_kept: boolean): void => {
            if (is_done) {
                return;
            }
            is_done = true;
            input.replaceWith(this.title);
            const text = input.value.trim();
            if (is_kept && text !== "" && text !== deck.title) {
                this.board.client.send({ kind: "deck", deck_id: deck.id, op: { kind: "rename_deck", title: text } });
            }
        };
        input.addEventListener("keydown", (event: KeyboardEvent) => {
            event.stopPropagation();
            if (event.key === "Enter") {
                finish(true);
            } else if (event.key === "Escape") {
                finish(false);
            }
        });
        input.addEventListener("blur", () => finish(true));
    }

    private notes_changed(): void {
        clearTimeout(this.notes_timer);
        this.notes_timer = setTimeout(() => this.save_notes(), DeckEditor.NOTES_DELAY_MS);
    }

    private show_notes(text: string): void {
        this.notes.value = text;
        Dom.fit(this.notes);
    }

    /** Keep what the user typed in the notes; the notes the deck brings in are never sent back. */
    private save_notes(): void {
        clearTimeout(this.notes_timer);
        const deck_id = this.notes_deck_id;
        const slide_id = this.notes_slide_id;
        if (!this.is_notes_edited || deck_id === null || slide_id === null) {
            return;
        }
        this.is_notes_edited = false;
        const deck = this.board.deck;
        const slide = deck?.id === deck_id ? deck.list_slides.find((candidate: Slide) => candidate.id === slide_id) : undefined;
        if (deck?.id === deck_id && (slide === undefined || slide.notes === this.notes.value)) {
            return;
        }
        this.board.client.send({ kind: "deck", deck_id, op: { kind: "set_notes", slide_id, notes: this.notes.value } });
    }

    private async add_picture(): Promise<void> {
        const deck = this.board.deck;
        const file = this.file_input.files?.[0];
        this.file_input.value = "";
        if (deck === undefined || file === undefined) {
            return;
        }
        const reader = new FileReader();
        const data_url = await new Promise<string>((resolve, reject) => {
            reader.addEventListener("load", () => resolve(typeof reader.result === "string" ? reader.result : ""));
            reader.addEventListener("error", () => reject(reader.error ?? new Error("the picture could not be read")));
            reader.readAsDataURL(file);
        });
        const image = await AssetImage.prepare(data_url);
        const asset: DeckAsset = {
            id: SlidesModel.new_id("a"),
            name: file.name.replace(/\.[a-z0-9]+$/i, "").slice(0, SlidesModel.TITLE_MAX) || "Picture",
            mime: image.mime,
            width: image.width,
            height: image.height,
            bytes: image.data_url.length,
            added_at: new Date().toISOString(),
        };
        await this.board.client.add_asset(deck.id, asset, image.data_url);
        const slide = SlidesModel.blank_slide("image");
        slide.image = asset.id;
        slide.image_side = "full";
        this.board.client.send({ kind: "deck", deck_id: deck.id, op: { kind: "add_slide", slide, index: this.board.slide_index + 1 } });
        this.board.select_slide(slide.id);
    }

    private press(event: PointerEvent, slide_id: string, element: HTMLElement): void {
        if (event.button !== 0) {
            return;
        }
        const start_y = event.clientY;
        let offset = 0;
        const on_move = (move: PointerEvent): void => {
            if (this.dragging_slide_id === null) {
                if (Math.abs(move.clientY - start_y) < DeckEditor.DRAG_THRESHOLD) {
                    return;
                }
                this.dragging_slide_id = slide_id;
                element.classList.add("is-dragging");
                this.rail.classList.add("is-sorting");
            }
            offset = move.clientY - start_y;
            element.style.transform = `translateY(${offset}px)`;
        };
        const on_up = (): void => {
            document.removeEventListener("pointermove", on_move);
            document.removeEventListener("pointerup", on_up);
            document.removeEventListener("pointercancel", on_up);
            if (this.dragging_slide_id === null) {
                return;
            }
            this.dragging_slide_id = null;
            element.addEventListener("click", (click: MouseEvent) => click.stopImmediatePropagation(), { capture: true, once: true });
            const deck = this.board.deck;
            const list_thumbs = [...this.rail.children];
            const from = list_thumbs.indexOf(element);
            const middle = element.getBoundingClientRect().top + element.getBoundingClientRect().height / 2;
            const target = list_thumbs.filter((other: Element) => other !== element && other.getBoundingClientRect().top + other.getBoundingClientRect().height / 2 < middle).length;
            const settled = element.getBoundingClientRect().top;
            element.style.transform = "";
            element.classList.remove("is-dragging");
            this.rail.classList.remove("is-sorting");
            if (deck !== undefined && target !== from) {
                this.board.client.send({ kind: "deck", deck_id: deck.id, op: { kind: "move_slide", slide_id, index: target } });
            }
            const delta = settled - element.getBoundingClientRect().top;
            if (Math.abs(delta) >= 1 && !Dom.is_reduced_motion()) {
                element.animate([{ transform: `translateY(${delta}px)` }, { transform: "none" }], { duration: DeckEditor.MOVE_MS, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" });
            }
        };
        document.addEventListener("pointermove", on_move);
        document.addEventListener("pointerup", on_up);
        document.addEventListener("pointercancel", on_up);
    }

    private key(event: KeyboardEvent): void {
        if (this.board.is_presenting || SlideKeys.is_typing_target(event.target)) {
            return;
        }
        if (document.querySelector(".menu, .sheet-backdrop") !== null) {
            return;
        }
        const deck = this.board.deck;
        const action = SlideKeys.editor(SlideKeys.press_of(event));
        if (action === undefined || deck === undefined) {
            return;
        }
        event.preventDefault();
        switch (action.kind) {
            case "step":
                this.board.step(action.step);
                break;
            case "first":
                this.board.go_to(0);
                break;
            case "last":
                this.board.go_to(deck.list_slides.length - 1);
                break;
            case "present":
                this.board.present(true);
                break;
            default:
                break;
        }
    }
}
