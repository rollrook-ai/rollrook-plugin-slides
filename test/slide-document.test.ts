import { describe, expect, it } from "vitest";
import { SlidesModel } from "../src/deck-model.js";
import type { Slide } from "../src/deck-model.js";
import { SlideDocument } from "../src/slide-document.js";
import { SlideText } from "../src/slide-text.js";
import { SlideTheme } from "../src/slide-theme.js";
import { SlideFrame } from "../src/ui/slide-frame.js";

function page(fields: Partial<Slide>, is_still = false): string {
    const slide: Slide = { ...SlidesModel.blank_slide(fields.layout ?? "bullets"), ...fields };
    return SlideDocument.page({ theme: SlidesModel.default_theme(), slide, scheme: "dark", map_assets: new Map([["pic", "data:image/png;base64,AAAA"]]), is_still });
}

describe("isolation", () => {
    it("puts the content security policy first in the head, letting nothing load or leave", () => {
        const html = page({ title: "T" });
        const head = html.slice(html.indexOf("<head>"), html.indexOf("</head>"));
        expect(head.indexOf("Content-Security-Policy")).toBeLessThan(head.indexOf("<style>"));
        for (const directive of ["default-src 'none'", "connect-src 'none'", "frame-src 'none'", "form-action 'none'", "img-src data: blob:"]) {
            expect(SlideDocument.CONTENT_SECURITY_POLICY).toContain(directive);
        }
        expect(SlideDocument.CONTENT_SECURITY_POLICY).not.toMatch(/https?:|\*/);
    });

    it("sandboxes every slide's frame with scripts and nothing else", () => {
        expect(SlideDocument.SANDBOX).toBe("allow-scripts");
        const frame = new SlideFrame("thumb-frame", "Slide");
        expect(frame.element.getAttribute("sandbox")).toBe("allow-scripts");
        expect(frame.element.getAttribute("sandbox")).not.toContain("allow-same-origin");
        frame.release();
    });

    it("escapes every text field, so a field never carries markup", () => {
        const html = page({ title: "<img src=x onerror=alert(1)>", list_bullets: ["<script>bad()</script>"], body: "\"quoted\" & 'single'" });
        expect(html).not.toContain("<img src=x");
        expect(html).not.toContain("<script>bad()");
        expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
        expect(html).toContain("&quot;quoted&quot; &amp; &#39;single&#39;");
    });

    it("keeps a slide's own CSS and script from closing their elements", () => {
        const html = page({ css: "a{}</style><script>evil()</script>", js: "const s = '</script><script>evil()</script>'; <!-- x" });
        expect(html).not.toContain("</style><script>evil()");
        expect(html).not.toMatch(/'<\/script><script>evil/);
        expect(html).toContain("<\\/script>");
        expect(html).toContain("<\\!--");
    });

    it("writes only data: pictures into the slide", () => {
        const html = page({ layout: "image", image: "pic", html: "<img src=\"asset:pic\"><img src=\"asset:other\">" });
        expect(html).toContain("src=\"data:image/png;base64,AAAA\"");
        expect(html).toContain("asset:other");
    });
});

describe("theme", () => {
    it("writes both schemes' variables, black on white and white on black", () => {
        const css = SlideTheme.variables({ accent: "ocean", typeface: "serif", css: "" });
        expect(css).toContain(":root[data-scheme=\"light\"]");
        expect(css).toMatch(/data-scheme="light"\][^}]*--slide-bg: #ffffff;[^}]*--slide-fg: #000000;/);
        expect(css).toMatch(/data-scheme="dark"\][^}]*--slide-bg: #000000;[^}]*--slide-fg: #ffffff;/);
        expect(css).toContain(SlideTheme.map_accents.ocean.light);
        expect(css).toContain(SlideTheme.map_accents.ocean.dark);
        for (const variable of SlideTheme.LIST_VARIABLES) {
            expect(css).toContain(`${variable}:`);
        }
    });

    it("starts in the scheme it is given and switches on the page's message", () => {
        const html = page({ title: "T" });
        expect(html).toContain("data-scheme=\"dark\"");
        expect(html).toContain(SlideDocument.SCHEME_MESSAGE);
        expect(html).toContain("event.source !== parent");
    });

    it("shows a still slide finished", () => {
        expect(page({ title: "T" }, true)).toContain("data-mode=\"still\"");
        expect(page({ title: "T" }, true)).toContain("is_still: true");
    });

    it("draws the layouts in the variables, never in fixed black or white", () => {
        const layouts_css = page({}).split("<style>")[1] ?? "";
        const rules = layouts_css.slice(layouts_css.indexOf("*, *::before"));
        expect(rules).not.toMatch(/(?<![\w-])(#000(000)?|black)(?![\w-])/);
    });
});

describe("SlideText", () => {
    it("marks bold, italic and code and nothing else", () => {
        expect(SlideText.inline("**a** *b* `<c>`")).toBe("<strong>a</strong> <em>b</em> <code>&lt;c&gt;</code>");
        expect(SlideText.paragraphs("one\n\ntwo")).toBe("<p>one</p><p>two</p>");
    });

    it("writes chart numbers short", () => {
        expect(SlideText.compact(5_400_000, "$", "")).toBe("$5.4M");
        expect(SlideText.compact(-12_500, "", "")).toBe("-12.5k");
        expect(SlideText.compact(46, "", "%")).toBe("46%");
    });
});
