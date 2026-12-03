import { ui } from "@rollrook-ai/sdk";
import type { Deck, DeckEntry, Slide } from "../deck-model.js";
import { SlidesClient } from "../slides-client.js";
import { SlidesSync } from "../slides-sync.js";

/**
 * What the page shows and how it changes: the library and the open deck
 * from the client, the slide selected, whether the deck list is open and
 * whether the deck is being presented. It tells the assistant beside the
 * page which deck and slide are shown, and keeps that for its tools.
 */
export class SlidesBoard {
    static readonly CONTEXT_DELAY_MS = 250;

    readonly client: SlidesClient;

    private open_deck_id: string | null = null;
    private selected_slide_id: string | null = null;
    private is_list_shown = true;
    private is_presenting_now = false;
    private is_page_shown = true;
    private awaited_deck_id: string | null = null;
    private is_awaiting_first = false;
    private context_timer: ReturnType<typeof setTimeout> | undefined = undefined;
    private readonly set_listeners = new Set<() => void>();

    constructor() {
        this.client = new SlidesClient((message: string) => {
            ui.toast(message).catch((err: unknown) => console.error(err));
        });
        this.client.listen(() => this.changed());
    }

    /**
     * Read the library and reopen what the page last showed.
     */
    async start(): Promise<void> {
        await this.client.start();
        const shown = await SlidesSync.shown().catch(() => undefined);
        const entry = shown === undefined ? undefined : this.client.library.list_entries.find((candidate: DeckEntry) => candidate.id === shown.deck_id);
        const first = this.list_entries_shown()[0];
        if (shown !== undefined && entry !== undefined) {
            await this.open(entry.id, shown.slide_id);
        } else if (first !== undefined) {
            await this.open(first.id, null);
        } else {
            this.is_awaiting_first = true;
        }
    }

    /** The open deck's id, or null. */
    get deck_id(): string | null {
        return this.open_deck_id;
    }

    /** The open deck, once read. */
    get deck(): Deck | undefined {
        const deck = this.client.deck;
        return deck !== undefined && deck.id === this.open_deck_id ? deck : undefined;
    }

    /** The selected slide's id, or null. */
    get slide_id(): string | null {
        return this.selected_slide_id;
    }

    /** The selected slide's position in the open deck, from 0, or -1. */
    get slide_index(): number {
        const deck = this.deck;
        if (deck === undefined) {
            return -1;
        }
        const index = deck.list_slides.findIndex((slide: Slide) => slide.id === this.selected_slide_id);
        return index === -1 && deck.list_slides.length > 0 ? 0 : index;
    }

    /** The selected slide, or undefined. */
    get slide(): Slide | undefined {
        return this.deck?.list_slides[this.slide_index];
    }

    /** Whether the deck list is open. */
    get is_list_open(): boolean {
        return this.is_list_shown;
    }

    /** Whether the open deck is being presented. */
    get is_presenting(): boolean {
        return this.is_presenting_now;
    }

    /**
     * @param listener - called after every change
     * @returns a function that removes it
     */
    listen(listener: () => void): () => void {
        this.set_listeners.add(listener);
        return () => this.set_listeners.delete(listener);
    }

    /** The decks in the main list, not archived. */
    list_entries_shown(): DeckEntry[] {
        return this.client.library.list_entries.filter((entry: DeckEntry) => entry.archived_at === null);
    }

    /**
     * Open a deck at a slide.
     *
     * @param deck_id - the deck's id
     * @param slide_id - the slide, or null for its first
     */
    async open(deck_id: string, slide_id: string | null): Promise<void> {
        this.open_deck_id = deck_id;
        this.selected_slide_id = slide_id;
        this.changed();
        await this.client.open(deck_id);
        if (this.open_deck_id !== deck_id) {
            return;
        }
        const deck = this.deck;
        if (deck !== undefined && !deck.list_slides.some((slide: Slide) => slide.id === this.selected_slide_id)) {
            this.selected_slide_id = deck.list_slides[0]?.id ?? null;
        }
        this.changed();
    }

    /**
     * Open a deck the background view is still making, once it is in the library.
     *
     * @param deck_id - the new deck's id
     */
    open_when_made(deck_id: string): void {
        this.awaited_deck_id = deck_id;
    }

    /**
     * @param slide_id - the slide to select in the open deck
     */
    select_slide(slide_id: string): void {
        this.selected_slide_id = slide_id;
        this.changed();
    }

    /**
     * Go forward or back through the open deck.
     *
     * @param step - how many slides, negative to go back
     * @returns whether the slide changed
     */
    step(step: number): boolean {
        const deck = this.deck;
        if (deck === undefined || deck.list_slides.length === 0) {
            return false;
        }
        const index = Math.max(0, Math.min(this.slide_index + step, deck.list_slides.length - 1));
        const slide = deck.list_slides[index];
        if (slide === undefined || index === this.slide_index) {
            return false;
        }
        this.select_slide(slide.id);
        return true;
    }

    /**
     * Go to a slide by its position.
     *
     * @param index - its position, from 0; past the end goes to the last
     */
    go_to(index: number): void {
        const deck = this.deck;
        const slide = deck?.list_slides[Math.max(0, Math.min(index, deck.list_slides.length - 1))];
        if (slide !== undefined) {
            this.select_slide(slide.id);
        }
    }

    /**
     * @param is_open - whether the deck list shows
     */
    show_list(is_open: boolean): void {
        this.is_list_shown = is_open;
        this.changed();
    }

    /**
     * @param is_presenting - whether the deck is being presented
     */
    present(is_presenting: boolean): void {
        this.is_presenting_now = is_presenting && this.deck !== undefined && this.deck.list_slides.length > 0;
        this.changed();
    }

    /**
     * Whether the page is on screen; the assistant hears of it only while it is.
     *
     * @param is_shown - whether the page shows
     */
    show_page(is_shown: boolean): void {
        this.is_page_shown = is_shown;
        this.tell_assistant();
    }

    /** Tell the views something changed. */
    changed(): void {
        const first = this.is_awaiting_first && this.open_deck_id === null ? this.list_entries_shown()[0] : undefined;
        if (first !== undefined) {
            this.is_awaiting_first = false;
            this.open(first.id, null).catch((err: unknown) => console.error(err));
            return;
        }
        const awaited = this.awaited_deck_id;
        if (awaited !== null && this.client.library.list_entries.some((entry: DeckEntry) => entry.id === awaited)) {
            this.awaited_deck_id = null;
            this.open(awaited, null).catch((err: unknown) => console.error(err));
            return;
        }
        const deck = this.deck;
        if (this.open_deck_id !== null && this.client.is_ready && !this.client.library.list_entries.some((entry: DeckEntry) => entry.id === this.open_deck_id)) {
            const next = this.list_entries_shown()[0];
            this.open_deck_id = null;
            this.selected_slide_id = null;
            this.is_presenting_now = false;
            if (next !== undefined) {
                this.open(next.id, null).catch((err: unknown) => console.error(err));
            }
        } else if (deck !== undefined && this.selected_slide_id !== null && !deck.list_slides.some((slide: Slide) => slide.id === this.selected_slide_id)) {
            this.selected_slide_id = deck.list_slides[Math.min(Math.max(this.slide_index, 0), deck.list_slides.length - 1)]?.id ?? null;
        }
        for (const listener of [...this.set_listeners]) {
            listener();
        }
        this.tell_assistant();
    }

    /**
     * What the assistant is told the page shows.
     *
     * @returns the chip's title and the detail, or undefined when no deck is open
     */
    context(): { title: string; detail: string } | undefined {
        const deck = this.deck;
        if (deck === undefined) {
            return undefined;
        }
        const index = this.slide_index;
        const slide = deck.list_slides[index];
        const list_lines = [`The Slides page shows the deck “${deck.title}” (deck id ${deck.id}, ${deck.list_slides.length} slides).`];
        if (slide !== undefined) {
            const title = slide.title.trim() === "" ? "" : `, titled “${slide.title.trim().slice(0, 120)}”`;
            list_lines.push(`${this.is_presenting_now ? "It is presenting" : "It has selected"} slide ${index + 1} (slide id ${slide.id}, layout ${slide.layout}${title}).`);
        }
        list_lines.push("read_slide gives the slide whole; update_slide changes it.");
        return { title: deck.title.slice(0, 80), detail: list_lines.join(" ") };
    }

    private tell_assistant(): void {
        clearTimeout(this.context_timer);
        this.context_timer = setTimeout(() => {
            const context = this.is_page_shown ? this.context() : undefined;
            ui.context(context?.title, context?.detail).catch((err: unknown) => console.error(err));
            const deck = this.deck;
            if (deck !== undefined && this.is_page_shown) {
                SlidesSync.keep_shown({
                    deck_id: deck.id,
                    slide_id: this.slide?.id ?? null,
                    slide_index: Math.max(this.slide_index, 0),
                    is_presenting: this.is_presenting_now,
                    shown_at: new Date().toISOString(),
                }).catch((err: unknown) => console.error(err));
            }
        }, SlidesBoard.CONTEXT_DELAY_MS);
    }
}
