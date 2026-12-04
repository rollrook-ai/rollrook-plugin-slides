import type { DeckTheme, Slide, SlideColumn } from "./deck-model.js";
import { SlideChart } from "./slide-chart.js";
import { SlideKeys } from "./slide-keys.js";
import { SlideText } from "./slide-text.js";
import type { Scheme } from "./slide-theme.js";
import { SlideTheme } from "./slide-theme.js";

/** What one slide's page is made from. */
export interface SlidePageOptions {
    theme: DeckTheme;
    slide: Slide;
    scheme: Scheme;
    /** Each picture's data URL, by asset id. */
    map_assets: ReadonlyMap<string, string>;
    /** Show the slide finished, with no entrance: thumbnails and the PDF. */
    is_still: boolean;
}

/**
 * Builds the page one slide runs in: a sandboxed frame's `srcdoc`, never
 * the plugin's own page. Its content security policy lets nothing load from
 * the network and nothing leave; the frame is sandboxed with scripts only,
 * so the slide's script runs in an opaque origin with no way to RollRook's
 * bridge, the plugin's storage or the page around it. The slide is laid out
 * at 1920 by 1080 and scaled to whatever size its frame has.
 */
export class SlideDocument {
    /** The sandbox every slide's frame has: scripts, and nothing else. */
    static readonly SANDBOX = "allow-scripts";

    static readonly CONTENT_SECURITY_POLICY = [
        "default-src 'none'",
        "img-src data: blob:",
        "media-src data: blob:",
        "font-src data:",
        "style-src 'unsafe-inline'",
        "script-src 'unsafe-inline'",
        "connect-src 'none'",
        "frame-src 'none'",
        "worker-src 'none'",
        "form-action 'none'",
        "base-uri 'none'",
    ].join("; ");

    /** The message the page sends a slide's frame when RollRook's theme changes. */
    static readonly SCHEME_MESSAGE = "rollrook-slides-scheme";

    /** The message a slide's frame sends the page with a key that moves through the deck, pressed while the frame has the focus. */
    static readonly KEY_MESSAGE = "rollrook-slides-key";

    static readonly ASSET_PATTERN = /asset:([A-Za-z0-9_-]+)/g;

    static readonly LIST_CODE_KEYWORDS = [
        "async", "await", "break", "case", "catch", "class", "const", "continue", "def", "default", "do", "elif", "else",
        "enum", "export", "extends", "false", "fn", "for", "from", "func", "function", "if", "impl", "import", "in",
        "interface", "let", "match", "mut", "new", "nil", "None", "null", "pub", "return", "self", "static", "struct",
        "switch", "this", "throw", "true", "True", "False", "try", "type", "use", "var", "while", "with", "yield",
    ];

    /**
     * @param options - the slide, its deck's theme, the scheme and the pictures
     * @returns the slide's page, for a sandboxed frame's `srcdoc`
     */
    static page(options: SlidePageOptions): string {
        const slide = options.slide;
        const body = SlideDocument.body(slide, options.map_assets);
        const deck_css = SlideDocument.style_text(SlideDocument.assets_in(options.theme.css, options.map_assets));
        const slide_css = SlideDocument.style_text(SlideDocument.assets_in(slide.css, options.map_assets));
        const script = slide.js.trim() === "" ? "" : `<script>try {\n${SlideDocument.script_text(slide.js)}\n} catch (err) { console.error(err); }</script>`;
        const list_classes = ["slide", `layout-${slide.layout}`];
        if (slide.is_accent) {
            list_classes.push("is-accent");
        }
        if (slide.layout === "image") {
            list_classes.push(`image-${slide.image_side}`);
        }
        return [
            `<!doctype html>`,
            `<html lang="en" data-scheme="${options.scheme}" data-mode="${options.is_still ? "still" : "live"}">`,
            `<head>`,
            `<meta charset="utf-8">`,
            `<meta http-equiv="Content-Security-Policy" content="${SlideDocument.CONTENT_SECURITY_POLICY}">`,
            `<style>${SlideTheme.variables(options.theme)}\n${SlideDocument.BASE_CSS}</style>`,
            deck_css === "" ? "" : `<style>${deck_css}</style>`,
            slide_css === "" ? "" : `<style>${slide_css}</style>`,
            `</head>`,
            `<body>`,
            `<div id="stage"><div class="${list_classes.join(" ")}">${body}</div></div>`,
            `<script>${SlideDocument.runtime(options.is_still)}</script>`,
            script,
            `</body>`,
            `</html>`,
        ].join("\n");
    }

    /**
     * Put each `asset:<id>` in a slide's own markup or CSS as the picture's data URL.
     *
     * @param text - the markup or CSS
     * @param map_assets - each picture's data URL, by asset id
     * @returns the text with the pictures in it
     */
    static assets_in(text: string, map_assets: ReadonlyMap<string, string>): string {
        return text.replace(SlideDocument.ASSET_PATTERN, (match: string, asset_id: string) => map_assets.get(asset_id) ?? match);
    }

    /**
     * @param css - a slide's or deck's CSS
     * @returns it unable to close its `<style>` element
     */
    static style_text(css: string): string {
        return css.replace(/<\/style/gi, "<\\/style");
    }

    /**
     * @param js - a slide's script
     * @returns it unable to close its `<script>` element or open a comment that hides the rest
     */
    static script_text(js: string): string {
        return js.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");
    }

    /**
     * @param code - source code
     * @returns its markup, with comments, strings, numbers and keywords marked
     */
    static highlight(code: string): string {
        const pattern = /(\/\/[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][A-Za-z0-9_]*)/g;
        const set_keywords = new Set(SlideDocument.LIST_CODE_KEYWORDS);
        let markup = "";
        let last = 0;
        for (const match of code.matchAll(pattern)) {
            const index = match.index;
            markup += SlideText.escape(code.slice(last, index));
            const [text, comment, string, number, word] = match;
            if (comment !== undefined) {
                markup += `<span class="tok-comment">${SlideText.escape(text)}</span>`;
            } else if (string !== undefined) {
                markup += `<span class="tok-string">${SlideText.escape(text)}</span>`;
            } else if (number !== undefined) {
                markup += `<span class="tok-number">${SlideText.escape(text)}</span>`;
            } else if (word !== undefined && set_keywords.has(word)) {
                markup += `<span class="tok-keyword">${SlideText.escape(text)}</span>`;
            } else {
                markup += SlideText.escape(text);
            }
            last = index + text.length;
        }
        return markup + SlideText.escape(code.slice(last));
    }

    private static body(slide: Slide, map_assets: ReadonlyMap<string, string>): string {
        const extra = slide.html.trim() === "" ? "" : `<div class="slide-html">${SlideDocument.assets_in(slide.html, map_assets)}</div>`;
        if (slide.layout === "custom") {
            return extra;
        }
        return SlideDocument.layout(slide, map_assets) + extra;
    }

    private static layout(slide: Slide, map_assets: ReadonlyMap<string, string>): string {
        let order = 0;
        const attributes = (class_name: string): string => `class="${class_name} enter" style="--i: ${order++}"`;
        const field = (tag: string, class_name: string, text: string): string => (text.trim() === ""
            ? ""
            : `<${tag} ${attributes(class_name)}>${SlideText.inline(text)}</${tag}>`);
        const paragraphs = (class_name: string, text: string): string => (text.trim() === ""
            ? ""
            : `<div ${attributes(class_name)}>${SlideText.paragraphs(text)}</div>`);
        const bullets = (list_bullets: string[]): string => (list_bullets.length === 0
            ? ""
            : `<ul class="bullets">${list_bullets.map((bullet: string) => `<li ${attributes("bullet")}>${SlideText.inline(bullet)}</li>`).join("")}</ul>`);
        switch (slide.layout) {
            case "title":
                return `<div class="title-block"><div ${attributes("rule")}></div>${field("h1", "title", slide.title)}${field("p", "subtitle", slide.subtitle)}${paragraphs("body", slide.body)}</div>`;
            case "section":
                return `<div class="section-block">${field("p", "kicker", slide.label)}${field("h1", "title", slide.title)}${field("p", "subtitle", slide.subtitle)}</div>`;
            case "bullets":
                return `<header class="head">${field("h2", "title", slide.title)}${field("p", "subtitle", slide.subtitle)}</header><div class="content">${paragraphs("body", slide.body)}${bullets(slide.list_bullets)}</div>`;
            case "two_column":
                return `<header class="head">${field("h2", "title", slide.title)}${field("p", "subtitle", slide.subtitle)}</header><div class="columns count-${Math.max(1, Math.min(slide.list_columns.length, 3))}">${slide.list_columns.map((column: SlideColumn) => `<section class="column">${field("h3", "column-heading", column.heading)}${paragraphs("body", column.body)}${bullets(column.list_bullets)}</section>`).join("")}</div>`;
            case "big_number":
                return `<div class="number-block">${field("p", "kicker", slide.title)}${field("div", "number", slide.number)}${field("p", "label", slide.label)}${paragraphs("body", slide.body)}</div>`;
            case "chart":
                return `<header class="head">${field("h2", "title", slide.title)}${field("p", "subtitle", slide.subtitle)}</header><div ${attributes("chart-box")}>${slide.chart === null ? "" : SlideChart.svg(slide.chart)}</div>${field("p", "caption", slide.caption)}`;
            case "image": {
                const url = slide.image === null ? undefined : map_assets.get(slide.image);
                const picture = url === undefined
                    ? `<div class="image-missing"></div>`
                    : `<img class="slide-image fit-${slide.image_fit}" src="${SlideText.escape(url)}" alt="${SlideText.escape(slide.caption || slide.title)}">`;
                const text = `${field("h2", "title", slide.title)}${field("p", "subtitle", slide.subtitle)}${paragraphs("body", slide.body)}${bullets(slide.list_bullets)}${field("p", "caption", slide.caption)}`;
                return `<figure class="image-frame">${picture}</figure>${text === "" ? "" : `<div class="image-text">${text}</div>`}`;
            }
            case "quote":
                return `<blockquote class="quote-block"><div ${attributes("quote-mark")}>“</div>${field("p", "quote", slide.quote)}${field("p", "attribution", slide.attribution)}</blockquote>`;
            case "code":
                return `<header class="head">${field("h2", "title", slide.title)}${field("p", "subtitle", slide.subtitle)}</header><figure ${attributes("code-box")}>${slide.language.trim() === "" ? "" : `<figcaption class="code-language">${SlideText.escape(slide.language)}</figcaption>`}<pre><code>${SlideDocument.highlight(slide.code)}</code></pre></figure>${field("p", "caption", slide.caption)}`;
            default:
                return "";
        }
    }

    private static runtime(is_still: boolean): string {
        return `(() => {
const root = document.documentElement;
const stage = document.getElementById("stage");
const list_scheme_handlers = [];
const fit = () => {
  const scale = Math.min(innerWidth / ${SlideTheme.WIDTH}, innerHeight / ${SlideTheme.HEIGHT}) || 1;
  const left = (innerWidth - ${SlideTheme.WIDTH} * scale) / 2;
  const top = (innerHeight - ${SlideTheme.HEIGHT} * scale) / 2;
  stage.style.transform = "translate(" + left + "px, " + top + "px) scale(" + scale + ")";
};
fit();
addEventListener("resize", fit);
addEventListener("message", (event) => {
  const data = event.data;
  if (event.source !== parent || !data || data.type !== "${SlideDocument.SCHEME_MESSAGE}") return;
  if (data.scheme !== "light" && data.scheme !== "dark") return;
  root.dataset.scheme = data.scheme;
  for (const handler of list_scheme_handlers) {
    try { handler(data.scheme); } catch (err) { console.error(err); }
  }
});
const list_forwarded_keys = ${JSON.stringify(SlideKeys.LIST_FORWARDED_KEYS)};
addEventListener("keydown", (event) => {
  const target = event.target;
  if (target instanceof HTMLElement && (target.isContentEditable || ${JSON.stringify([...SlideKeys.SET_TYPING_TAGS])}.includes(target.tagName))) return;
  if (event.defaultPrevented || !list_forwarded_keys.includes(event.key)) return;
  event.preventDefault();
  parent.postMessage({ type: "${SlideDocument.KEY_MESSAGE}", key: event.key, is_meta: event.metaKey, is_ctrl: event.ctrlKey, is_alt: event.altKey }, "*");
});
window.slide = Object.freeze({
  is_still: ${is_still ? "true" : "false"},
  get scheme() { return root.dataset.scheme; },
  color(name) { return getComputedStyle(root).getPropertyValue("--slide-" + name).trim(); },
  on_scheme(handler) { if (typeof handler === "function") list_scheme_handlers.push(handler); },
  element: stage.firstElementChild,
});
})();`;
    }

    private static readonly BASE_CSS = `
*, *::before, *::after { box-sizing: border-box; }
html, body { margin: 0; width: 100%; height: 100%; overflow: hidden; }
html { background: var(--slide-bg); transition: background-color 320ms ease; }
body { background: var(--slide-bg); color: var(--slide-fg); font-family: var(--slide-font); -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility; }
#stage { position: absolute; left: 0; top: 0; width: ${SlideTheme.WIDTH}px; height: ${SlideTheme.HEIGHT}px; transform-origin: 0 0; }
.slide { position: relative; width: 100%; height: 100%; overflow: hidden; display: flex; flex-direction: column; padding: 112px 136px; background: var(--slide-bg); color: var(--slide-fg); transition: background-color 320ms ease, color 320ms ease; font-size: 40px; line-height: 1.38; }
.slide.is-accent { --slide-fg: var(--slide-on-accent); --slide-muted: color-mix(in srgb, var(--slide-on-accent) 74%, var(--slide-accent-fill)); --slide-subtle: color-mix(in srgb, var(--slide-on-accent) 46%, var(--slide-accent-fill)); --slide-line: color-mix(in srgb, var(--slide-on-accent) 22%, var(--slide-accent-fill)); --slide-surface: color-mix(in srgb, var(--slide-on-accent) 10%, var(--slide-accent-fill)); --slide-accent: var(--slide-on-accent); background: var(--slide-accent-fill); color: var(--slide-on-accent); }
h1, h2, h3, p, ul, figure, blockquote { margin: 0; }
strong { font-weight: 680; }
em { font-style: italic; }
code { font-family: var(--slide-mono); font-size: 0.88em; padding: 0.06em 0.28em; border-radius: 0.24em; background: var(--slide-surface); }
.title { font-weight: 720; letter-spacing: -0.028em; line-height: 1.06; text-wrap: balance; }
h1.title { font-size: 112px; }
h2.title { font-size: 72px; }
.subtitle { margin-top: 22px; color: var(--slide-muted); font-size: 42px; font-weight: 450; line-height: 1.3; text-wrap: balance; }
.kicker { margin-bottom: 28px; color: var(--slide-accent); font-size: 32px; font-weight: 650; letter-spacing: 0.01em; }
.body p + p { margin-top: 0.7em; }
.body { color: var(--slide-muted); text-wrap: pretty; }
.caption { margin-top: 28px; color: var(--slide-muted); font-size: 30px; }
.head { flex: none; margin-bottom: 64px; }
.content { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 40px; }
.bullets { list-style: none; padding: 0; display: flex; flex-direction: column; gap: 30px; }
.bullets li { position: relative; padding-left: 58px; font-size: 44px; line-height: 1.3; text-wrap: pretty; }
.bullets li::before { content: ""; position: absolute; left: 4px; top: 0.5em; width: 18px; height: 18px; margin-top: -9px; border-radius: 6px; background: var(--slide-accent); }
.layout-title { justify-content: center; }
.title-block { max-width: 1500px; }
.title-block .rule { width: 96px; height: 12px; margin-bottom: 52px; border-radius: 6px; background: var(--slide-accent); }
.title-block .body { margin-top: 44px; max-width: 1200px; }
.layout-section { justify-content: flex-end; padding-bottom: 160px; }
.layout-section h1.title { font-size: 128px; }
.section-block { max-width: 1560px; border-left: 12px solid var(--slide-accent); padding-left: 64px; }
.columns { flex: 1; min-height: 0; display: grid; gap: 72px; }
.columns.count-1 { grid-template-columns: 1fr; }
.columns.count-2 { grid-template-columns: 1fr 1fr; }
.columns.count-3 { grid-template-columns: 1fr 1fr 1fr; gap: 56px; }
.column { display: flex; flex-direction: column; gap: 26px; padding-top: 34px; border-top: 4px solid var(--slide-line); }
.column:first-child { border-top-color: var(--slide-accent); }
.column-heading { font-size: 46px; font-weight: 680; letter-spacing: -0.015em; line-height: 1.15; }
.column .bullets li { font-size: 36px; padding-left: 46px; }
.column .bullets li::before { width: 14px; height: 14px; margin-top: -7px; border-radius: 5px; }
.column .body { font-size: 36px; }
.layout-big_number { justify-content: center; }
.number { font-size: 300px; font-weight: 760; letter-spacing: -0.05em; line-height: 0.92; color: var(--slide-accent); font-variant-numeric: tabular-nums; }
.number-block .label { margin-top: 36px; font-size: 56px; font-weight: 600; letter-spacing: -0.015em; max-width: 1400px; text-wrap: balance; }
.number-block .body { margin-top: 28px; max-width: 1300px; }
.layout-chart .head { margin-bottom: 40px; }
.chart-box { flex: 1; min-height: 0; display: flex; align-items: stretch; }
.chart { width: 100%; height: 100%; overflow: visible; font-family: var(--slide-font); }
.chart-grid { stroke: var(--slide-line); stroke-width: 2; stroke-dasharray: 2 10; stroke-linecap: round; }
.chart-axis { stroke: var(--slide-subtle); stroke-width: 2.5; }
.chart-tick { fill: var(--slide-subtle); font-size: 24px; font-variant-numeric: tabular-nums; }
.chart-label { fill: var(--slide-muted); font-size: 26px; font-weight: 500; transition: fill 320ms ease; }
.chart-label.is-dimmed { fill: var(--slide-subtle); }
.chart-label.is-legend { fill: var(--slide-fg); font-size: 28px; }
.chart-value { fill: var(--slide-fg); font-size: 26px; font-weight: 650; font-variant-numeric: tabular-nums; animation: chart-fade 480ms ease both; }
.chart-value.is-key { font-size: 32px; }
.chart-value.is-legend { fill: var(--slide-muted); animation: none; }
.chart-bar { transform-box: fill-box; animation: chart-grow-y 900ms cubic-bezier(0.2, 0.8, 0.2, 1) both; transition: fill 320ms ease; }
.chart-bar.is-horizontal { animation-name: chart-grow-x; }
.chart-line { fill: none; stroke-width: 6; stroke-linecap: round; stroke-linejoin: round; stroke-dasharray: 1; stroke-dashoffset: 0; animation: chart-draw 1300ms cubic-bezier(0.45, 0, 0.2, 1) both; }
.chart-area { opacity: 0.16; animation: chart-area-in 900ms ease both; }
.chart-dot { stroke: var(--slide-bg); stroke-width: 4; animation: chart-fade 360ms ease both; }
.chart-slice { animation: chart-fade 700ms ease both; transition: stroke 320ms ease; }
.chart-center { fill: var(--slide-fg); font-size: 96px; font-weight: 740; letter-spacing: -0.03em; animation: chart-fade 600ms 300ms ease both; }
.chart-center-label { fill: var(--slide-muted); font-size: 28px; animation: chart-fade 600ms 380ms ease both; }
.chart-legend-row { animation: chart-fade 500ms ease both; }
.chart-legend-row.is-dimmed .chart-label { fill: var(--slide-muted); }
.layout-image { padding: 0; flex-direction: row; }
.image-frame { position: relative; flex: 1; min-width: 0; overflow: hidden; background: var(--slide-surface); }
.slide-image { display: block; width: 100%; height: 100%; animation: image-in 1100ms cubic-bezier(0.2, 0.8, 0.2, 1) both; }
.slide-image.fit-cover { object-fit: cover; }
.slide-image.fit-contain { object-fit: contain; }
.image-missing { width: 100%; height: 100%; background: repeating-linear-gradient(135deg, var(--slide-surface) 0 24px, transparent 24px 48px); }
.image-text { flex: none; width: 760px; display: flex; flex-direction: column; justify-content: center; gap: 0; padding: 112px 100px; }
.image-text .bullets { margin-top: 40px; }
.image-text .body { margin-top: 32px; }
.image-right .image-frame { order: 2; }
.image-full .image-frame { position: absolute; inset: 0; }
.image-full .image-text { position: absolute; left: 0; right: 0; bottom: 0; width: auto; padding: 220px 136px 104px; --slide-fg: #ffffff; --slide-muted: rgba(255, 255, 255, 0.78); color: #ffffff; background: linear-gradient(to top, rgba(0, 0, 0, 0.72), rgba(0, 0, 0, 0.36) 58%, transparent); }
.layout-quote { justify-content: center; }
.quote-block { position: relative; max-width: 1560px; padding-left: 8px; }
.quote-mark { height: 150px; margin-bottom: 8px; color: var(--slide-accent); font-family: "New York", ui-serif, Georgia, serif; font-size: 280px; line-height: 1; }
.quote { font-size: 72px; font-weight: 560; letter-spacing: -0.02em; line-height: 1.2; text-wrap: balance; }
.attribution { margin-top: 52px; color: var(--slide-muted); font-size: 36px; font-weight: 500; }
.attribution::before { content: "\\2014\\2002"; }
.code-box { position: relative; flex: 1; min-height: 0; overflow: hidden; border-radius: 28px; background: var(--slide-surface); box-shadow: inset 0 0 0 2px var(--slide-line); }
.code-box pre { margin: 0; padding: 56px 64px; font-family: var(--slide-mono); font-size: 32px; line-height: 1.5; white-space: pre; color: var(--slide-fg); tab-size: 4; }
.code-box pre code { padding: 0; background: none; font-size: inherit; }
.code-language { position: absolute; top: 24px; right: 32px; color: var(--slide-subtle); font-family: var(--slide-mono); font-size: 24px; }
.tok-comment { color: var(--slide-subtle); font-style: italic; }
.tok-string { color: var(--slide-accent); }
.tok-number { color: var(--slide-accent); }
.tok-keyword { font-weight: 700; }
.slide-html { position: relative; }
.layout-custom .slide-html { flex: 1; min-height: 0; }
.enter { animation: slide-enter 760ms cubic-bezier(0.2, 0.8, 0.2, 1) both; animation-delay: calc(var(--i, 0) * 80ms + 120ms); }
@keyframes slide-enter { from { opacity: 0; transform: translateY(28px); } to { opacity: 1; transform: none; } }
@keyframes chart-grow-y { from { transform: scaleY(0); } to { transform: scaleY(1); } }
@keyframes chart-grow-x { from { transform: scaleX(0); } to { transform: scaleX(1); } }
@keyframes chart-draw { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
@keyframes chart-area-in { from { opacity: 0; } to { opacity: 0.16; } }
@keyframes chart-fade { from { opacity: 0; } to { opacity: 1; } }
@keyframes image-in { from { opacity: 0; transform: scale(1.04); } to { opacity: 1; transform: none; } }
html[data-mode="still"] *, html[data-mode="still"] *::before, html[data-mode="still"] *::after { animation-delay: 0s !important; animation-duration: 0s !important; transition-duration: 0s !important; }
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation-delay: 0s !important; animation-duration: 0s !important; transition-duration: 0s !important; } }
@media print { html, body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
`;
}
