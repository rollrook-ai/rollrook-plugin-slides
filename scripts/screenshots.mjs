import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import { createServer } from "vite";

/**
 * Renders the README's screenshots: starts the dev server, where the mock
 * host stands in for RollRook and the background view seeds the sample
 * decks, and photographs the page in a headless browser with a throwaway
 * profile, in the light and the dark theme.
 */
class ScreenshotRun {
    static OUT_DIR = "screenshots";

    static SCALE = 2;

    /** Slides play their entrance on real time, whatever the page's clock says. */
    static SETTLE_MS = 1600;

    static PAGE_SIZE = { width: 1320, height: 820 };

    static TOOLBAR_TAG = "rollrook-mock-host";

    static DEMO_NOW = new Date("2026-12-03T10:30:00+08:00");

    /**
     * @param browser - the headless browser
     * @param base_url - where the dev server listens
     * @param scheme - light or dark
     * @returns a page showing the Slides page with its sample decks
     */
    static async open(browser, base_url, scheme) {
        const context = await browser.newContext({
            viewport: ScreenshotRun.PAGE_SIZE,
            deviceScaleFactor: ScreenshotRun.SCALE,
            colorScheme: scheme,
            reducedMotion: "no-preference",
            locale: "en-GB",
            timezoneId: "Asia/Singapore",
        });
        await context.clock.install({ time: ScreenshotRun.DEMO_NOW });
        await context.addInitScript((is_dark) => {
            if (window.top === window) {
                localStorage.setItem("rollrook-mock/theme", is_dark ? "dark" : "light");
            }
        }, scheme === "dark");
        const page = await context.newPage();
        page.on("pageerror", (err) => console.error(`page: ${err.message}`));
        page.on("console", (message) => {
            if (message.type() === "error") {
                console.error(`page: ${message.text()}`);
            }
        });
        await page.goto(`${base_url}page.html`);
        await page.waitForFunction(() => document.querySelectorAll(".deck-row").length > 0 && document.querySelector(".thumb") !== null);
        await page.addStyleTag({ content: `${ScreenshotRun.TOOLBAR_TAG} { display: none !important; }` });
        return page;
    }

    /**
     * Show a deck at a slide, as Open on a tool's result does.
     *
     * @param page - the page
     * @param deck_id - the deck
     * @param slide_id - the slide
     */
    static async show(page, deck_id, slide_id) {
        await page.evaluate(([deck, slide]) => window.__rollrookEvent("view.open", { viewId: "page", state: { deck_id: deck, slide_id: slide } }), [deck_id, slide_id]);
        await page.waitForFunction((slide) => document.querySelector(`.thumb.is-current[data-slide-id="${slide}"]`) !== null, slide_id);
        await ScreenshotRun.settle(page);
    }

    /**
     * @param page - a page
     */
    static async settle(page) {
        await page.clock.runFor(ScreenshotRun.SETTLE_MS);
        await page.waitForTimeout(ScreenshotRun.SETTLE_MS);
    }

    /**
     * @param page - a page
     * @param name - the file's name without extension
     */
    static async save(page, name) {
        const file_path = path.join(ScreenshotRun.OUT_DIR, `${name}.png`);
        await page.screenshot({ path: file_path });
        console.log(file_path);
    }

    /**
     * @param browser - the headless browser
     * @param base_url - where the dev server listens
     * @param scheme - light or dark
     */
    static async shoot(browser, base_url, scheme) {
        const page = await ScreenshotRun.open(browser, base_url, scheme);
        await ScreenshotRun.show(page, "d-review", "s-r3");
        await page.locator(".history-header").click();
        await page.mouse.move(880, 700);
        await ScreenshotRun.settle(page);
        await ScreenshotRun.save(page, `chart-${scheme}`);
        await page.locator(".history-header").click();
        await page.mouse.move(880, 700);
        await ScreenshotRun.show(page, "d-launch", "s-l2");
        await ScreenshotRun.save(page, `image-${scheme}`);
        await ScreenshotRun.show(page, "d-launch", "s-l3");
        await page.locator(".list-toggle").click();
        await page.mouse.move(880, 700);
        await ScreenshotRun.settle(page);
        await ScreenshotRun.save(page, `collapsed-${scheme}`);
        await page.locator(".list-toggle").click();
        await ScreenshotRun.show(page, "d-review", "s-r6");
        await page.locator(".present-button").click();
        await ScreenshotRun.settle(page);
        await page.mouse.move(660, 500);
        await page.mouse.move(670, 520);
        await page.waitForTimeout(400);
        await ScreenshotRun.save(page, `present-${scheme}`);
        await page.keyboard.press("Escape");
        await page.context().close();
    }
}

async function main() {
    fs.mkdirSync(ScreenshotRun.OUT_DIR, { recursive: true });
    const server = await createServer({ server: { port: 0, strictPort: false }, logLevel: "error" });
    await server.listen();
    const base_url = server.resolvedUrls?.local[0] ?? "http://localhost:5173/";
    const browser = await chromium.launch({ headless: true });
    try {
        for (const scheme of ["light", "dark"]) {
            await ScreenshotRun.shoot(browser, base_url, scheme);
        }
    } finally {
        await browser.close();
        await server.close();
    }
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
