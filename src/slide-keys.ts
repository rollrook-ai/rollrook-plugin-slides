import { Wire } from "@rollrook-ai/sdk";
/** A key press as the slides read it: the key and the modifiers held with it. */
export interface SlideKeyPress {
    key: string;
    is_meta: boolean;
    is_ctrl: boolean;
    is_alt: boolean;
}

/** What a key press asks of the slides. */
export type SlideKeyAction =
    | { kind: "step"; step: number }
    | { kind: "first" }
    | { kind: "last" }
    | { kind: "present" }
    | { kind: "fullscreen" }
    | { kind: "stop" };

/**
 * The keys that move through a deck: in the editor, the arrows, Page Up and
 * Page Down, Home and End; while presenting, those and Space, with F for
 * full screen and Escape to stop. A slide's frame passes these keys on to
 * the page, so they work whichever frame holds the focus.
 */
export class SlideKeys {
    static readonly LIST_EDITOR_NEXT_KEYS = ["ArrowRight", "ArrowDown", "PageDown"];

    static readonly LIST_EDITOR_BACK_KEYS = ["ArrowLeft", "ArrowUp", "PageUp"];

    static readonly LIST_PRESENTER_NEXT_KEYS = ["ArrowRight", "ArrowDown", "PageDown", " ", "Enter", "n"];

    static readonly LIST_PRESENTER_BACK_KEYS = ["ArrowLeft", "ArrowUp", "PageUp", "Backspace", "p"];

    static readonly LIST_FULLSCREEN_KEYS = ["f", "F"];

    static readonly KEY_FIRST = "Home";

    static readonly KEY_LAST = "End";

    static readonly KEY_STOP = "Escape";

    static readonly KEY_PRESENT = "Enter";

    /** The longest key name a slide's frame may pass on. */
    static readonly KEY_MAX_LENGTH = 16;

    /** Every key a slide's frame passes on to the page. */
    static readonly LIST_FORWARDED_KEYS = [...new Set([
        ...SlideKeys.LIST_PRESENTER_NEXT_KEYS,
        ...SlideKeys.LIST_PRESENTER_BACK_KEYS,
        ...SlideKeys.LIST_FULLSCREEN_KEYS,
        SlideKeys.KEY_FIRST,
        SlideKeys.KEY_LAST,
        SlideKeys.KEY_STOP,
    ])];

    static readonly SET_TYPING_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

    /**
     * @param event - a key event
     * @returns its key and modifiers
     */
    static press_of(event: KeyboardEvent): SlideKeyPress {
        return {
            key: event.key,
            is_meta: event.metaKey,
            is_ctrl: event.ctrlKey,
            is_alt: event.altKey,
        };
    }

    /**
     * @param target - where a key event was sent
     * @returns whether it is a field the user types in, which keeps its keys
     */
    static is_typing_target(target: EventTarget | null): boolean {
        return target instanceof HTMLElement && (target.isContentEditable || SlideKeys.SET_TYPING_TAGS.has(target.tagName));
    }

    /**
     * What a key does in the editor, outside a text field.
     *
     * @param press - the key and its modifiers
     * @returns the action, or undefined when the key does nothing there
     */
    static editor(press: SlideKeyPress): SlideKeyAction | undefined {
        if (press.key === SlideKeys.KEY_PRESENT && (press.is_meta || press.is_alt)) {
            return { kind: "present" };
        }
        if (press.is_meta || press.is_ctrl || press.is_alt) {
            return undefined;
        }
        if (SlideKeys.LIST_EDITOR_NEXT_KEYS.includes(press.key)) {
            return { kind: "step", step: 1 };
        }
        if (SlideKeys.LIST_EDITOR_BACK_KEYS.includes(press.key)) {
            return { kind: "step", step: -1 };
        }
        if (press.key === SlideKeys.KEY_FIRST) {
            return { kind: "first" };
        }
        if (press.key === SlideKeys.KEY_LAST) {
            return { kind: "last" };
        }
        return undefined;
    }

    /**
     * What a key does while presenting.
     *
     * @param press - the key and its modifiers
     * @returns the action, or undefined when the key does nothing there
     */
    static presenter(press: SlideKeyPress): SlideKeyAction | undefined {
        if (press.is_meta || press.is_ctrl) {
            return undefined;
        }
        if (SlideKeys.LIST_PRESENTER_NEXT_KEYS.includes(press.key)) {
            return { kind: "step", step: 1 };
        }
        if (SlideKeys.LIST_PRESENTER_BACK_KEYS.includes(press.key)) {
            return { kind: "step", step: -1 };
        }
        if (press.key === SlideKeys.KEY_FIRST) {
            return { kind: "first" };
        }
        if (press.key === SlideKeys.KEY_LAST) {
            return { kind: "last" };
        }
        if (SlideKeys.LIST_FULLSCREEN_KEYS.includes(press.key)) {
            return { kind: "fullscreen" };
        }
        if (press.key === SlideKeys.KEY_STOP) {
            return { kind: "stop" };
        }
        return undefined;
    }

    /**
     * Read a key a slide's frame passed on, accepting only the keys frames pass.
     *
     * @param data - the message's data
     * @param message_type - the type a key message carries
     * @returns the key press, or undefined when the message is not a well-formed key message
     */
    static forwarded(data: unknown, message_type: string): SlideKeyPress | undefined {
        if (!Wire.is_record(data)) {
            return undefined;
        }
        const key = data["key"];
        if (
            data["type"] !== message_type
            || typeof key !== "string"
            || key.length > SlideKeys.KEY_MAX_LENGTH
            || !SlideKeys.LIST_FORWARDED_KEYS.includes(key)
        ) {
            return undefined;
        }
        return {
            key,
            is_meta: data["is_meta"] === true,
            is_ctrl: data["is_ctrl"] === true,
            is_alt: data["is_alt"] === true,
        };
    }
}
