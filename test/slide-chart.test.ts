import { describe, expect, it } from "vitest";
import type { ChartKind, ChartSpec } from "../src/deck-model.js";
import { SlideChart } from "../src/slide-chart.js";

function spec(kind: ChartKind): ChartSpec {
    return {
        kind,
        list_labels: ["North", "South", "<East>"],
        list_series: [{ name: "This year", list_values: [12, -4, 30] }, { name: "Last year", list_values: [10, 2, 18] }],
        unit_prefix: "$",
        unit_suffix: "k",
        highlight: null,
    };
}

describe("SlideChart", () => {
    it("picks round ticks that hold every value and zero", () => {
        expect(SlideChart.scale([3.1, 3.6, 4.2, 5.4]).list_ticks).toEqual([0, 2, 4, 6]);
        const scale = SlideChart.scale([-4, 30]);
        expect(scale.min).toBeLessThanOrEqual(-4);
        expect(scale.max).toBeGreaterThanOrEqual(30);
        expect(scale.list_ticks).toContain(0);
    });

    it("draws every kind in the theme's variables, escaping labels", () => {
        for (const kind of ["column", "bar", "line", "area", "donut", "pie"] as const) {
            const svg = SlideChart.svg(spec(kind));
            expect(svg.startsWith("<svg")).toBe(true);
            expect(svg).toContain("var(--slide-series-");
            expect(svg).not.toMatch(/fill="#|stroke="#/);
            expect(svg).toContain("&lt;East&gt;");
            expect(svg).not.toContain("<East>");
        }
    });

    it("draws the highlighted label in the accent and the rest quieter", () => {
        const svg = SlideChart.svg({ ...spec("column"), list_series: [{ name: "Only", list_values: [1, 2, 3] }], highlight: 2 });
        expect(svg.match(/fill="var\(--slide-accent\)"/g)).toHaveLength(1);
        expect(svg.match(/fill="var\(--slide-line\)"/g)).toHaveLength(2);
    });

    it("draws an empty chart rather than failing", () => {
        expect(SlideChart.svg({ ...spec("line"), list_labels: [] })).toContain("An empty chart");
    });
});
