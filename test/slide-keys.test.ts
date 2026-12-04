import { describe, expect, it } from "vitest";
import { SlidesModel } from "../src/deck-model.js";
import { SlideDocument } from "../src/slide-document.js";
import { SlideKeys } from "../src/slide-keys.js";
import type { SlideKeyPress } from "../src/slide-keys.js";

function press(key: string, modifiers: Partial<SlideKeyPress> = {}): SlideKeyPress {
    return { key, is_meta: false, is_ctrl: false, is_alt: false, ...modifiers };
}

describe("editor keys", () => {
    it("moves forward with right, down and page down, and back with left, up and page up", () => {
        for (const key of ["ArrowRight", "ArrowDown", "PageDown"]) {
            expect(SlideKeys.editor(press(key))).toEqual({ kind: "step", step: 1 });
        }
        for (const key of ["ArrowLeft", "ArrowUp", "PageUp"]) {
            expect(SlideKeys.editor(press(key))).toEqual({ kind: "step", step: -1 });
        }
    });

    it("goes to the first slide with Home and the last with End", () => {
        expect(SlideKeys.editor(press("Home"))).toEqual({ kind: "first" });
        expect(SlideKeys.editor(press("End"))).toEqual({ kind: "last" });
    });

    it("presents with command or option and Return, and leaves Space and plain Return alone", () => {
        expect(SlideKeys.editor(press("Enter", { is_meta: true }))).toEqual({ kind: "present" });
        expect(SlideKeys.editor(press("Enter", { is_alt: true }))).toEqual({ kind: "present" });
        expect(SlideKeys.editor(press("Enter"))).toBeUndefined();
        expect(SlideKeys.editor(press(" "))).toBeUndefined();
    });

    it("leaves keys held with a modifier to the system", () => {
        expect(SlideKeys.editor(press("ArrowRight", { is_meta: true }))).toBeUndefined();
        expect(SlideKeys.editor(press("ArrowLeft", { is_ctrl: true }))).toBeUndefined();
        expect(SlideKeys.editor(press("End", { is_alt: true }))).toBeUndefined();
    });

    it("leaves keys typed in a field to the field", () => {
        const list_fields = [document.createElement("input"), document.createElement("textarea"), document.createElement("select")];
        for (const field of list_fields) {
            expect(SlideKeys.is_typing_target(field)).toBe(true);
        }
        const editable = document.createElement("div");
        editable.contentEditable = "true";
        document.body.append(editable);
        expect(SlideKeys.is_typing_target(editable)).toBe(true);
        expect(SlideKeys.is_typing_target(document.createElement("iframe"))).toBe(false);
        expect(SlideKeys.is_typing_target(document.body)).toBe(false);
        expect(SlideKeys.is_typing_target(null)).toBe(false);
        editable.remove();
    });
});

describe("presenter keys", () => {
    it("moves with the arrows, Space and page up and down", () => {
        for (const key of ["ArrowRight", "ArrowDown", "PageDown", " "]) {
            expect(SlideKeys.presenter(press(key))).toEqual({ kind: "step", step: 1 });
        }
        for (const key of ["ArrowLeft", "ArrowUp", "PageUp"]) {
            expect(SlideKeys.presenter(press(key))).toEqual({ kind: "step", step: -1 });
        }
    });

    it("toggles full screen with F, stops with Escape and jumps with Home and End", () => {
        expect(SlideKeys.presenter(press("f"))).toEqual({ kind: "fullscreen" });
        expect(SlideKeys.presenter(press("F"))).toEqual({ kind: "fullscreen" });
        expect(SlideKeys.presenter(press("Escape"))).toEqual({ kind: "stop" });
        expect(SlideKeys.presenter(press("Home"))).toEqual({ kind: "first" });
        expect(SlideKeys.presenter(press("End"))).toEqual({ kind: "last" });
    });

    it("leaves command and control shortcuts alone", () => {
        expect(SlideKeys.presenter(press("ArrowRight", { is_meta: true }))).toBeUndefined();
        expect(SlideKeys.presenter(press("f", { is_ctrl: true }))).toBeUndefined();
        expect(SlideKeys.presenter(press("x"))).toBeUndefined();
    });
});

describe("keys from a slide's frame", () => {
    it("passes on every key the editor or the presenter uses", () => {
        for (const key of ["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " ", "f", "Escape"]) {
            expect(SlideKeys.LIST_FORWARDED_KEYS).toContain(key);
        }
    });

    it("reads a well-formed key message", () => {
        const data = { type: SlideDocument.KEY_MESSAGE, key: "ArrowRight", is_meta: false, is_ctrl: false, is_alt: true };
        expect(SlideKeys.forwarded(data, SlideDocument.KEY_MESSAGE)).toEqual(press("ArrowRight", { is_alt: true }));
    });

    it("refuses other messages and keys frames do not pass", () => {
        expect(SlideKeys.forwarded({ type: SlideDocument.SCHEME_MESSAGE, key: "ArrowRight" }, SlideDocument.KEY_MESSAGE)).toBeUndefined();
        expect(SlideKeys.forwarded({ type: SlideDocument.KEY_MESSAGE, key: "Tab" }, SlideDocument.KEY_MESSAGE)).toBeUndefined();
        expect(SlideKeys.forwarded({ type: SlideDocument.KEY_MESSAGE, key: 37 }, SlideDocument.KEY_MESSAGE)).toBeUndefined();
        expect(SlideKeys.forwarded("ArrowRight", SlideDocument.KEY_MESSAGE)).toBeUndefined();
        expect(SlideKeys.forwarded(null, SlideDocument.KEY_MESSAGE)).toBeUndefined();
    });

    it("has every slide's page pass its keys to the page around it, unless a field or the slide's own script takes them", () => {
        const html = SlideDocument.page({
            theme: SlidesModel.default_theme(),
            slide: SlidesModel.blank_slide("bullets"),
            scheme: "light",
            map_assets: new Map(),
            is_still: false,
        });
        expect(html).toContain(`addEventListener("keydown"`);
        expect(html).toContain(`parent.postMessage({ type: "${SlideDocument.KEY_MESSAGE}"`);
        expect(html).toContain("event.defaultPrevented");
        expect(html).toContain("isContentEditable");
    });
});
