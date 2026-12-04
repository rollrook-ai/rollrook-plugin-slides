import "@rollrook-ai/sdk/theme.css";
import "./styles/base.css";
import "./styles/page.css";
import { Wire, events, theme, ui } from "@rollrook-ai/sdk";
import type { ViewOpen } from "@rollrook-ai/sdk";
import manifest from "../rollrook-plugin.json";
import { DeckEditor } from "./ui/deck-editor.js";
import { DeckList } from "./ui/deck-list.js";
import { Dom } from "./ui/dom.js";
import { PdfExport } from "./ui/pdf-export.js";
import { Presenter } from "./ui/presenter.js";
import { SlideFrame } from "./ui/slide-frame.js";
import { SlidesBoard } from "./ui/slides-board.js";

if (import.meta.env.DEV) {
    const { MockHost } = await import("@rollrook-ai/sdk/mock");
    MockHost.install({ manifest });
}

/**
 * The full page in RollRook's content area: the decks in a column that
 * folds away, the open deck's slides, the selected slide large, and
 * presenting over it all.
 */
class SlidesPage {
    static readonly SCHEME_ATTRIBUTE = "data-rr-scheme";

    private readonly board = new SlidesBoard();

    async start(): Promise<void> {
        theme.follow();
        SlideFrame.follow_scheme(SlidesPage.scheme());
        SlideFrame.forward_keys();
        const board = this.board;
        const list = new DeckList(board, Dom.by_id("decks"));
        const editor = new DeckEditor(board, Dom.by_id("editor"), () => this.export_pdf());
        const presenter = new Presenter(board);
        board.listen(() => {
            list.render();
            editor.render();
            presenter.render();
            document.body.classList.toggle("is-list-closed", !board.is_list_open);
        });
        new MutationObserver(() => {
            SlideFrame.follow_scheme(SlidesPage.scheme());
            board.changed();
        }).observe(document.documentElement, { attributes: true, attributeFilter: [SlidesPage.SCHEME_ATTRIBUTE] });
        events.on("view.open", (opened: ViewOpen) => this.open_at(opened));
        events.on("visibility", (change) => board.show_page(change.is_shown));
        board.changed();
        await board.start();
    }

    private static scheme(): "light" | "dark" {
        const marked = document.documentElement.getAttribute(SlidesPage.SCHEME_ATTRIBUTE);
        if (marked === "dark" || marked === "light") {
            return marked;
        }
        return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    }

    private open_at(opened: ViewOpen): void {
        const state = opened.state;
        if (!Wire.is_record(state) || typeof state["deck_id"] !== "string") {
            return;
        }
        const slide_id = typeof state["slide_id"] === "string" ? state["slide_id"] : null;
        this.board.present(false);
        this.board.open(state["deck_id"], slide_id).catch((err: unknown) => console.error(err));
    }

    private export_pdf(): void {
        const deck = this.board.deck;
        if (deck === undefined) {
            return;
        }
        PdfExport.save(deck, this.board.client.assets).catch((err: unknown) => {
            console.error(err);
            ui.toast(`The PDF could not be made: ${err instanceof Error ? err.message : String(err)}`).catch(() => undefined);
        });
    }
}

new SlidesPage().start().catch((err: unknown) => console.error(err));
