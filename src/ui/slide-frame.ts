import type { DeckTheme, Slide } from "../deck-model.js";
import { SlideDocument } from "../slide-document.js";
import type { SlidePageOptions } from "../slide-document.js";
import type { Scheme } from "../slide-theme.js";

/**
 * One slide shown in a sandboxed frame: scripts may run, in an opaque
 * origin, with nothing else allowed. Every frame on the page is told when
 * RollRook's theme changes, so slides switch scheme in place without
 * reloading.
 */
export class SlideFrame {
    private static readonly set_frames = new Set<SlideFrame>();

    private static current_scheme: Scheme = "light";

    /** The frame element, to place in the page. */
    readonly element: HTMLIFrameElement;

    private shown_options: SlidePageOptions | undefined = undefined;

    private shown_key = "";

    /**
     * @param class_name - the frame's classes
     * @param label - what it shows, for assistive technology
     */
    constructor(class_name: string, label: string) {
        this.element = document.createElement("iframe");
        this.element.className = class_name;
        this.element.setAttribute("sandbox", SlideDocument.SANDBOX);
        this.element.setAttribute("referrerpolicy", "no-referrer");
        this.element.setAttribute("tabindex", "-1");
        this.element.title = label;
        this.element.addEventListener("load", () => this.tell_scheme());
        SlideFrame.set_frames.add(this);
    }

    /** The scheme slides are drawn in. */
    static get scheme(): Scheme {
        return SlideFrame.current_scheme;
    }

    /**
     * Follow RollRook's theme: every frame is told, and new ones start in it.
     *
     * @param scheme - light or dark
     */
    static follow_scheme(scheme: Scheme): void {
        SlideFrame.current_scheme = scheme;
        for (const frame of SlideFrame.set_frames) {
            frame.tell_scheme();
        }
    }

    /**
     * Show a slide; the frame reloads only when the slide's page changed.
     *
     * @param options - the slide, its deck's theme, its pictures, and whether it shows finished
     */
    show(options: { theme: DeckTheme; slide: Slide; map_assets: ReadonlyMap<string, string>; is_still: boolean }): void {
        const key = JSON.stringify([options.slide, options.theme, options.is_still, [...options.map_assets.keys()]]);
        if (key === this.shown_key) {
            return;
        }
        this.shown_key = key;
        this.shown_options = { ...options, scheme: SlideFrame.current_scheme };
        this.element.srcdoc = SlideDocument.page(this.shown_options);
    }

    /** Show the slide again from its start, as when it comes in while presenting. */
    replay(): void {
        if (this.shown_options === undefined) {
            return;
        }
        this.shown_options = { ...this.shown_options, scheme: SlideFrame.current_scheme };
        this.element.srcdoc = SlideDocument.page(this.shown_options);
    }

    /** Stop following the theme; the frame is leaving the page. */
    release(): void {
        SlideFrame.set_frames.delete(this);
        this.element.remove();
    }

    private tell_scheme(): void {
        this.element.contentWindow?.postMessage({ type: SlideDocument.SCHEME_MESSAGE, scheme: SlideFrame.current_scheme }, "*");
    }
}
