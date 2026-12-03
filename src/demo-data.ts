import { AssetImage } from "./asset-image.js";
import type { Deck, DeckAsset, DeckGroup, Library, Slide } from "./deck-model.js";
import { SlidesModel } from "./deck-model.js";
import type { SlidesSeed } from "./slides-store.js";

/** Sample decks for `vite dev` and the screenshots: invented companies, numbers and people only. */
export class DemoData {
    static readonly DAY_MS = 86_400_000;

    static readonly RIDGE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" width="1600" height="1000">
<defs>
<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0d1330"/><stop offset="0.55" stop-color="#3b3f8f"/><stop offset="1" stop-color="#9aa7e6"/></linearGradient>
<linearGradient id="far" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5a62b8"/><stop offset="1" stop-color="#363c84"/></linearGradient>
<linearGradient id="mid" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2c3173"/><stop offset="1" stop-color="#1b1f52"/></linearGradient>
<linearGradient id="near" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#151a40"/><stop offset="1" stop-color="#090c22"/></linearGradient>
<radialGradient id="glow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#e9ecff" stop-opacity="0.95"/><stop offset="0.35" stop-color="#c5cbff" stop-opacity="0.5"/><stop offset="1" stop-color="#c5cbff" stop-opacity="0"/></radialGradient>
</defs>
<rect width="1600" height="1000" fill="url(#sky)"/>
<circle cx="1110" cy="520" r="260" fill="url(#glow)"/>
<circle cx="1110" cy="520" r="74" fill="#f2f3ff"/>
<path d="M0 640 L180 520 L320 590 L470 470 L640 580 L800 500 L960 590 L1120 480 L1300 600 L1450 530 L1600 600 L1600 1000 L0 1000Z" fill="url(#far)" opacity="0.9"/>
<path d="M0 760 L140 650 L300 720 L460 610 L620 700 L760 640 L920 740 L1080 640 L1260 730 L1420 660 L1600 740 L1600 1000 L0 1000Z" fill="url(#mid)"/>
<path d="M0 880 L200 790 L380 850 L560 770 L760 860 L960 800 L1160 880 L1360 810 L1600 880 L1600 1000 L0 1000Z" fill="url(#near)"/>
</svg>`;

    static readonly WAVES_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 1200" width="1200" height="1200">
<defs>
<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0b2a3f"/><stop offset="1" stop-color="#06131f"/></linearGradient>
<linearGradient id="line" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5cc8ff" stop-opacity="0.15"/><stop offset="0.5" stop-color="#7fe0d0"/><stop offset="1" stop-color="#5cc8ff" stop-opacity="0.15"/></linearGradient>
</defs>
<rect width="1200" height="1200" fill="url(#bg)"/>
<g fill="none" stroke="url(#line)" stroke-width="3">
${Array.from({ length: 22 }, (_value: unknown, index: number) => `<path d="M-50 ${260 + index * 32} C 250 ${140 + index * 30}, 450 ${420 + index * 26}, 700 ${300 + index * 30} S 1100 ${200 + index * 34}, 1250 ${320 + index * 30}" opacity="${(0.25 + (index % 5) * 0.15).toFixed(2)}"/>`).join("\n")}
</g>
</svg>`;

    /**
     * @param now - the moment the samples are made at
     * @returns the library, its decks and their pictures
     */
    static seed(now: Date): SlidesSeed {
        const day = (days_ago: number): Date => new Date(now.getTime() - days_ago * DemoData.DAY_MS);
        const team: DeckGroup = { id: "g-team", name: "Team updates", is_collapsed: false, created_at: day(40).toISOString() };
        const talks: DeckGroup = { id: "g-talks", name: "Talks", is_collapsed: false, created_at: day(30).toISOString() };
        const map_assets = new Map<string, string>();
        const review = DemoData.review(day(1));
        const launch = DemoData.launch(day(3), map_assets);
        const principles = DemoData.principles(day(9), map_assets);
        const reading = DemoData.reading(day(5));
        const offsite = DemoData.offsite(day(60));
        let library: Library = SlidesModel.empty_library();
        library = SlidesModel.apply_library(library, { kind: "create_group", group: team }, now);
        library = SlidesModel.apply_library(library, { kind: "create_group", group: talks }, now);
        const list_placed: [Deck, string | null][] = [
            [offsite, null],
            [principles, talks.id],
            [reading, null],
            [launch, team.id],
            [review, team.id],
        ];
        for (const [deck, group_id] of list_placed) {
            library = SlidesModel.apply_library(library, { kind: "put_entry", entry: SlidesModel.entry_of(deck, undefined, group_id) }, now);
        }
        library = SlidesModel.apply_library(library, { kind: "archive_deck", deck_id: offsite.id }, day(20));
        library.revision = 1;
        return { library, list_decks: [review, launch, principles, reading, offsite], map_assets };
    }

    private static deck(id: string, title: string, at: Date, list_slides: Slide[]): Deck {
        const deck = SlidesModel.empty_deck(title, at);
        deck.id = id;
        deck.list_slides = list_slides;
        return deck;
    }

    private static slide(id: string, fields: Partial<Slide> & Pick<Slide, "layout">): Slide {
        return { ...SlidesModel.blank_slide(fields.layout), ...fields, id };
    }

    private static asset(id: string, name: string, svg: string, at: Date, map_assets: Map<string, string>, deck_id: string): DeckAsset {
        const data_url = AssetImage.svg_data_url(svg);
        const size = AssetImage.svg_size(svg);
        map_assets.set(`${deck_id}/${id}`, data_url);
        return { id, name, mime: "image/svg+xml", width: size.width, height: size.height, bytes: data_url.length, added_at: at.toISOString() };
    }

    private static review(at: Date): Deck {
        const deck = DemoData.deck("d-review", "Q3 business review", at, [
            DemoData.slide("s-r1", { layout: "title", title: "Q3 business review", subtitle: "Larkspur Analytics · October", notes: "Open with the headline: we beat plan for the third quarter running." }),
            DemoData.slide("s-r2", { layout: "big_number", title: "Net revenue retention", number: "128%", label: "Customers grew their spend faster than ever", body: "Up from 117% a year ago, led by the enterprise tier." }),
            DemoData.slide("s-r3", {
                layout: "chart",
                title: "Revenue by quarter",
                subtitle: "Recurring revenue, in millions",
                chart: { kind: "column", list_labels: ["Q4 ’24", "Q1", "Q2", "Q3"], list_series: [{ name: "Revenue", list_values: [3.1, 3.6, 4.2, 5.4] }], unit_prefix: "$", unit_suffix: "M", highlight: 3 },
                caption: "Q3 is the first quarter above five million.",
                notes: "Point at the Q3 bar; the jump is the enterprise launch.",
            }),
            DemoData.slide("s-r4", {
                layout: "chart",
                title: "Weekly active teams",
                chart: { kind: "area", list_labels: ["Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], list_series: [{ name: "Teams", list_values: [820, 910, 1040, 1180, 1320, 1510] }], unit_prefix: "", unit_suffix: "", highlight: null },
            }),
            DemoData.slide("s-r5", {
                layout: "two_column",
                title: "What worked, what did not",
                list_columns: [
                    { heading: "Worked", body: "", list_bullets: ["Self-serve onboarding halved setup time", "Usage-based pricing for the data tier", "Two new regions live"] },
                    { heading: "Did not", body: "", list_bullets: ["Partner channel stayed flat", "Mobile app slipped to Q4", "Support backlog peaked in August"] },
                ],
            }),
            DemoData.slide("s-r6", {
                layout: "chart",
                title: "Where new revenue came from",
                chart: { kind: "donut", list_labels: ["Enterprise", "Team", "Data tier", "Services"], list_series: [{ name: "Share", list_values: [46, 27, 19, 8] }], unit_prefix: "", unit_suffix: "%", highlight: 0 },
            }),
            DemoData.slide("s-r7", { layout: "quote", quote: "We replaced three dashboards with one, and the whole team actually opens it.", attribution: "Head of operations, a logistics customer" }),
            DemoData.slide("s-r8", { layout: "bullets", title: "Q4 priorities", list_bullets: ["Ship the mobile app to every customer", "Bring partner revenue to 10% of new bookings", "Cut first response time under two hours", "Hire the second platform team"], transition: "slide" }),
        ]);
        deck.theme = { accent: "iris", typeface: "sans", css: "" };
        return deck;
    }

    private static launch(at: Date, map_assets: Map<string, string>): Deck {
        const ridge = DemoData.asset("a-ridge", "Ridge at dusk", DemoData.RIDGE_SVG, at, map_assets, "d-launch");
        const deck = DemoData.deck("d-launch", "Atlas launch plan", at, [
            DemoData.slide("s-l1", { layout: "title", title: "Atlas launch plan", subtitle: "From private beta to general availability in eight weeks", is_accent: true }),
            DemoData.slide("s-l2", { layout: "image", title: "Where we are going", body: "One place to see every shipment, every delay and every cost, in real time.", image: ridge.id, image_side: "left", image_fit: "cover" }),
            DemoData.slide("s-l3", {
                layout: "custom",
                html: `<div class="timeline"><h2>Eight weeks to launch</h2><ol>${[["Week 1", "Beta feedback closed"], ["Week 3", "Pricing final"], ["Week 5", "Docs and onboarding"], ["Week 7", "Press and partners"], ["Week 8", "General availability"]].map(([week, text], index: number) => `<li style="--n: ${index}"><span class="week">${week}</span><span class="dot"></span><span class="what">${text}</span></li>`).join("")}</ol></div>`,
                css: `.timeline { padding: 0; height: 100%; display: flex; flex-direction: column; }
.timeline h2 { font-size: 72px; font-weight: 720; letter-spacing: -0.028em; margin: 0 0 120px; }
.timeline ol { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(5, 1fr); position: relative; }
.timeline ol::before { content: ""; position: absolute; left: 0; right: 0; top: 92px; height: 6px; border-radius: 3px; background: var(--slide-line); }
.timeline li { display: flex; flex-direction: column; gap: 28px; animation: rise 700ms cubic-bezier(0.2, 0.8, 0.2, 1) both; animation-delay: calc(var(--n) * 120ms + 200ms); }
.timeline .week { color: var(--slide-accent); font-size: 32px; font-weight: 650; }
.timeline .dot { width: 36px; height: 36px; border-radius: 50%; background: var(--slide-bg); border: 8px solid var(--slide-accent); position: relative; z-index: 1; }
.timeline li:last-child .dot { background: var(--slide-accent); }
.timeline .what { font-size: 38px; line-height: 1.25; padding-right: 32px; }
@keyframes rise { from { opacity: 0; transform: translateY(24px); } to { opacity: 1; transform: none; } }`,
                notes: "Walk through the weeks left to right.",
            }),
            DemoData.slide("s-l4", { layout: "section", label: "Part two", title: "Pricing", subtitle: "Three plans, one meter" }),
            DemoData.slide("s-l5", {
                layout: "chart",
                title: "Beta usage by plan",
                chart: { kind: "bar", list_labels: ["Starter", "Team", "Business", "Enterprise"], list_series: [{ name: "This month", list_values: [120, 340, 260, 180] }, { name: "Last month", list_values: [90, 280, 230, 120] }], unit_prefix: "", unit_suffix: "", highlight: null },
            }),
            DemoData.slide("s-l6", {
                layout: "code",
                title: "One call to start tracking",
                language: "TypeScript",
                code: `import { Atlas } from "@atlas/sdk";\n\nconst atlas = new Atlas({ key: process.env.ATLAS_KEY });\n\n// Every shipment, with live position and cost\nconst list_shipments = await atlas.shipments.list({ status: "moving" });\nfor (const shipment of list_shipments) {\n    console.log(shipment.id, shipment.eta, shipment.cost);\n}`,
            }),
        ]);
        deck.list_assets = [ridge];
        deck.theme = { accent: "ocean", typeface: "sans", css: "" };
        return deck;
    }

    private static principles(at: Date, map_assets: Map<string, string>): Deck {
        const waves = DemoData.asset("a-waves", "Waves", DemoData.WAVES_SVG, at, map_assets, "d-principles");
        const deck = DemoData.deck("d-principles", "Design principles", at, [
            DemoData.slide("s-p1", { layout: "title", title: "Calm software", subtitle: "Five principles for tools people use all day" }),
            DemoData.slide("s-p2", { layout: "image", title: "Quiet by default", subtitle: "Nothing moves unless something changed", image: waves.id, image_side: "full", image_fit: "cover", transition: "zoom" }),
            DemoData.slide("s-p3", { layout: "quote", quote: "The best interface is the one you stop noticing after the first week.", attribution: "From a design review" }),
            DemoData.slide("s-p4", {
                layout: "two_column",
                title: "Two kinds of speed",
                list_columns: [
                    { heading: "Fast to start", body: "Nothing to set up before the first useful result.", list_bullets: [] },
                    { heading: "Fast to repeat", body: "The hundredth time takes a keystroke, not a menu.", list_bullets: [] },
                ],
            }),
        ]);
        deck.list_assets = [waves];
        deck.theme = { accent: "jade", typeface: "serif", css: "" };
        return deck;
    }

    private static reading(at: Date): Deck {
        const deck = DemoData.deck("d-reading", "Reading group: systems papers", at, [
            DemoData.slide("s-g1", { layout: "title", title: "Reading group", subtitle: "Systems papers, every other Thursday" }),
            DemoData.slide("s-g2", { layout: "bullets", title: "This month", list_bullets: ["Log-structured storage, revisited", "Consensus without a leader", "Scheduling for tail latency"] }),
        ]);
        deck.theme = { accent: "plum", typeface: "rounded", css: "" };
        return deck;
    }

    private static offsite(at: Date): Deck {
        const deck = DemoData.deck("d-offsite", "Spring offsite agenda", at, [
            DemoData.slide("s-o1", { layout: "title", title: "Spring offsite", subtitle: "Two days, one plan" }),
            DemoData.slide("s-o2", { layout: "bullets", title: "Day one", list_bullets: ["Where we are", "What customers told us", "Dinner"] }),
        ]);
        deck.theme = { accent: "rose", typeface: "sans", css: "" };
        return deck;
    }
}
