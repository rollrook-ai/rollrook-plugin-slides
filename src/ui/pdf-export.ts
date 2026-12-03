import { ui } from "@rollrook-ai/sdk";
import type { Deck, Slide } from "../deck-model.js";
import { SlideFrame } from "./slide-frame.js";
import { Dom } from "./dom.js";

/**
 * Saves the open deck as a PDF through RollRook: one 16:9 page per slide,
 * 960 by 540 points, as PowerPoint's widescreen page is, in the theme
 * RollRook shows, each slide finished with its entrance done. The slides
 * are laid out as sheets the print styles alone show, then printed; text,
 * charts and SVG pictures stay vector.
 */
export class PdfExport {
    static readonly PAGE_WIDTH_POINTS = 960;

    static readonly PAGE_HEIGHT_POINTS = 540;

    /** A sheet's size in CSS pixels, so it fills the page: 96 pixels to 72 points. */
    static readonly SHEET_WIDTH_PX = 1280;

    static readonly SHEET_HEIGHT_PX = 720;

    /** Time for fonts and pictures to settle once every slide has loaded. */
    static readonly SETTLE_MS = 300;

    /** The longest the export waits for a slide to load. */
    static readonly LOAD_TIMEOUT_MS = 8000;

    private static is_running = false;

    /**
     * @param deck - the deck to export
     * @param map_assets - its pictures' data URLs, by asset id
     * @returns whether the user saved it
     */
    static async save(deck: Deck, map_assets: ReadonlyMap<string, string>): Promise<boolean> {
        if (PdfExport.is_running || deck.list_slides.length === 0) {
            return false;
        }
        PdfExport.is_running = true;
        const holder = Dom.element("div", "print-sheets");
        holder.setAttribute("aria-hidden", "true");
        const list_frames: SlideFrame[] = [];
        try {
            const list_loads = deck.list_slides.map((slide: Slide) => {
                const sheet = Dom.element("div", "print-sheet");
                const frame = new SlideFrame("print-frame", slide.title);
                list_frames.push(frame);
                sheet.append(frame.element);
                holder.append(sheet);
                const loaded = new Promise<void>((resolve) => {
                    frame.element.addEventListener("load", () => resolve(), { once: true });
                    setTimeout(resolve, PdfExport.LOAD_TIMEOUT_MS);
                });
                frame.show({ theme: deck.theme, slide, map_assets, is_still: true });
                return loaded;
            });
            document.body.append(holder);
            document.body.classList.add("is-printing");
            await Promise.all(list_loads);
            await new Promise<void>((resolve) => setTimeout(resolve, PdfExport.SETTLE_MS));
            return await ui.export_pdf({
                file_name: deck.title,
                width: PdfExport.PAGE_WIDTH_POINTS,
                height: PdfExport.PAGE_HEIGHT_POINTS,
            });
        } finally {
            for (const frame of list_frames) {
                frame.release();
            }
            holder.remove();
            document.body.classList.remove("is-printing");
            PdfExport.is_running = false;
        }
    }
}
