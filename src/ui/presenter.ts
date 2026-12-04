import type { Slide, TransitionName } from "../deck-model.js";
import { SlideKeys } from "../slide-keys.js";
import { SlideTheme } from "../slide-theme.js";
import { Dom } from "./dom.js";
import { Icons } from "./icons.js";
import type { SlidesBoard } from "./slides-board.js";
import { SlideFrame } from "./slide-frame.js";

/** One slide on screen while presenting, in a layer of its own so the next can come in over it. */
export interface PresentedSlide {
    layer: HTMLElement;
    frame: SlideFrame;
    slide_id: string;
}

/**
 * Presenting: the deck over the whole page, or the whole screen through the
 * Fullscreen API, a slide at a time. Keys, clicks and the controls move
 * through it; leaving full screen with Escape, rather than the button or
 * F, stops presenting. Each slide comes in with its transition and plays
 * its entrance; the controls fade after a moment without the pointer
 * moving and take no clicks while hidden.
 */
export class Presenter {
    static readonly IDLE_MS = 2200;

    static readonly TRANSITION_MS = 520;

    private readonly board: SlidesBoard;
    private readonly element = Dom.element("div", "presenter");
    private readonly screen = Dom.element("div", "presenter-screen");
    private readonly cover = Dom.element("div", "presenter-cover");
    private readonly controls = Dom.element("div", "presenter-controls");
    private readonly counter = Dom.element("span", "presenter-counter");
    private readonly progress = Dom.element("div", "presenter-progress");
    private readonly full_button = Dom.icon_button(Icons.MAXIMIZE, "Full screen", "icon-button presenter-button");
    private readonly back_button = Dom.icon_button(Icons.CHEVRON_LEFT, "Previous slide", "icon-button presenter-button");
    private readonly next_button = Dom.icon_button(Icons.CHEVRON_RIGHT, "Next slide", "icon-button presenter-button");
    private readonly close_button = Dom.icon_button(Icons.CLOSE, "Stop presenting", "icon-button presenter-button");
    private current: PresentedSlide | undefined = undefined;
    private shown_index = -1;
    private is_open = false;
    private is_leaving_fullscreen = false;
    private idle_timer: ReturnType<typeof setTimeout> | undefined = undefined;
    private readonly on_key = (event: KeyboardEvent): void => this.key(event);

    /**
     * @param board - the page's state
     */
    constructor(board: SlidesBoard) {
        this.board = board;
        this.element.setAttribute("role", "dialog");
        this.element.setAttribute("aria-label", "Presenting");
        this.element.hidden = true;
        this.back_button.addEventListener("click", (event: MouseEvent) => {
            event.stopPropagation();
            board.step(-1);
        });
        this.next_button.addEventListener("click", (event: MouseEvent) => {
            event.stopPropagation();
            board.step(1);
        });
        this.full_button.addEventListener("click", (event: MouseEvent) => {
            event.stopPropagation();
            this.toggle_fullscreen();
        });
        this.close_button.addEventListener("click", (event: MouseEvent) => {
            event.stopPropagation();
            board.present(false);
        });
        this.controls.append(this.back_button, this.counter, this.next_button, Dom.element("span", "presenter-divider"), this.full_button, this.close_button);
        this.controls.addEventListener("click", (event: MouseEvent) => event.stopPropagation());
        this.cover.addEventListener("click", (event: MouseEvent) => {
            const rect = this.element.getBoundingClientRect();
            board.step(event.clientX < rect.left + rect.width / 3 ? -1 : 1);
        });
        this.element.addEventListener("pointermove", () => this.wake());
        this.element.append(this.screen, this.cover, this.progress, this.controls);
        document.body.append(this.element);
        document.addEventListener("fullscreenchange", () => this.fullscreen_changed());
    }

    /** Follow the board: open, close, or show the slide now selected. */
    render(): void {
        const deck = this.board.deck;
        if (!this.board.is_presenting || deck === undefined) {
            if (this.is_open) {
                this.close();
            }
            return;
        }
        if (!this.is_open) {
            this.open();
        }
        const index = this.board.slide_index;
        const slide = deck.list_slides[index];
        if (slide === undefined) {
            return;
        }
        this.counter.textContent = `${index + 1} / ${deck.list_slides.length}`;
        this.progress.style.transform = `scaleX(${(index + 1) / deck.list_slides.length})`;
        this.progress.style.background = SlideTheme.accent_color(deck.theme.accent, SlideFrame.scheme);
        this.back_button.disabled = index === 0;
        this.next_button.disabled = index === deck.list_slides.length - 1;
        if (this.current?.slide_id === slide.id) {
            this.current.frame.show({ theme: deck.theme, slide, map_assets: this.board.client.assets, is_still: false });
            return;
        }
        const direction = index >= this.shown_index ? 1 : -1;
        this.shown_index = index;
        this.bring_in(slide, direction);
    }

    private bring_in(slide: Slide, direction: number): void {
        const deck = this.board.deck;
        if (deck === undefined) {
            return;
        }
        const layer = Dom.element("div", "presenter-layer");
        const frame = new SlideFrame("presenter-frame", "The slide presented");
        frame.show({ theme: deck.theme, slide, map_assets: this.board.client.assets, is_still: false });
        layer.append(frame.element);
        this.screen.append(layer);
        const outgoing = this.current;
        this.current = { layer, frame, slide_id: slide.id };
        if (outgoing === undefined || Dom.is_reduced_motion() || slide.transition === "none") {
            outgoing?.frame.release();
            outgoing?.layer.remove();
            return;
        }
        const options: KeyframeAnimationOptions = { duration: Presenter.TRANSITION_MS, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)", fill: "both" };
        layer.animate(Presenter.incoming(slide.transition, direction), options);
        const leaving = outgoing.layer.animate(Presenter.outgoing(slide.transition, direction), options);
        leaving.addEventListener("finish", () => {
            outgoing.frame.release();
            outgoing.layer.remove();
        });
    }

    private static incoming(transition: TransitionName, direction: number): Keyframe[] {
        switch (transition) {
            case "slide":
                return [{ transform: `translateX(${direction * 100}%)` }, { transform: "none" }];
            case "zoom":
                return [{ opacity: 0, transform: "scale(1.08)" }, { opacity: 1, transform: "none" }];
            default:
                return [{ opacity: 0 }, { opacity: 1 }];
        }
    }

    private static outgoing(transition: TransitionName, direction: number): Keyframe[] {
        switch (transition) {
            case "slide":
                return [{ transform: "none" }, { transform: `translateX(${direction * -30}%)`, opacity: 0.4 }];
            case "zoom":
                return [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(0.94)" }];
            default:
                return [{ opacity: 1 }, { opacity: 1 }];
        }
    }

    private open(): void {
        this.is_open = true;
        this.shown_index = -1;
        this.element.hidden = false;
        this.full_button.hidden = !document.fullscreenEnabled;
        requestAnimationFrame(() => this.element.classList.add("is-open"));
        document.addEventListener("keydown", this.on_key, true);
        if (document.fullscreenEnabled && document.fullscreenElement === null) {
            this.element.requestFullscreen().catch(() => undefined);
        }
        this.wake();
    }

    private close(): void {
        this.is_open = false;
        document.removeEventListener("keydown", this.on_key, true);
        clearTimeout(this.idle_timer);
        if (document.fullscreenElement === this.element) {
            document.exitFullscreen().catch(() => undefined);
        }
        this.element.classList.remove("is-open");
        const outgoing = this.current;
        this.current = undefined;
        setTimeout(() => {
            if (!this.is_open) {
                this.element.hidden = true;
                outgoing?.frame.release();
                outgoing?.layer.remove();
            }
        }, Dom.is_reduced_motion() ? 0 : Presenter.TRANSITION_MS / 2);
    }

    private toggle_fullscreen(): void {
        if (document.fullscreenElement === this.element) {
            this.is_leaving_fullscreen = true;
            document.exitFullscreen().catch(() => undefined);
        } else if (document.fullscreenEnabled) {
            this.element.requestFullscreen().catch(() => undefined);
        }
    }

    private fullscreen_changed(): void {
        const is_full = document.fullscreenElement === this.element;
        this.element.classList.toggle("is-fullscreen", is_full);
        this.full_button.innerHTML = is_full ? Icons.MINIMIZE : Icons.MAXIMIZE;
        this.full_button.title = is_full ? "Leave full screen" : "Full screen";
        this.full_button.setAttribute("aria-label", this.full_button.title);
        const is_asked = this.is_leaving_fullscreen;
        this.is_leaving_fullscreen = false;
        if (!is_full && !is_asked && this.is_open) {
            this.board.present(false);
        }
    }

    private wake(): void {
        this.element.classList.add("is-awake");
        clearTimeout(this.idle_timer);
        this.idle_timer = setTimeout(() => this.element.classList.remove("is-awake"), Presenter.IDLE_MS);
    }

    private key(event: KeyboardEvent): void {
        const deck = this.board.deck;
        const action = SlideKeys.presenter(SlideKeys.press_of(event));
        if (action === undefined || deck === undefined) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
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
            case "fullscreen":
                this.toggle_fullscreen();
                break;
            case "stop":
                this.board.present(false);
                break;
            default:
                break;
        }
    }
}
