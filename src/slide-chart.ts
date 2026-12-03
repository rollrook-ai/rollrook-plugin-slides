import type { ChartSeries, ChartSpec } from "./deck-model.js";
import { SlideText } from "./slide-text.js";

/** A value range and the ticks along it. */
export interface ChartScale {
    min: number;
    max: number;
    list_ticks: number[];
}

/**
 * Draws the chart layout's charts as SVG, in the slide's CSS variables so
 * they follow the theme, with their entrance written as CSS animations that
 * a still slide shows finished. Nothing is fetched: the charts are plain
 * markup made here.
 */
export class SlideChart {
    static readonly WIDTH = 1600;

    static readonly HEIGHT = 660;

    static readonly LABEL_SIZE = 24;

    static readonly VALUE_SIZE = 24;

    static readonly AXIS_WIDTH = 96;

    static readonly LABEL_BAND = 56;

    static readonly LEGEND_BAND = 64;

    static readonly TICK_COUNT = 5;

    static readonly VALUE_LABEL_MAX = 24;

    static readonly BAR_LABEL_WIDTH = 280;

    static readonly DONUT_LEGEND_WIDTH = 640;

    static readonly STAGGER_MS = 60;

    /**
     * @param spec - what to draw
     * @returns the chart's SVG markup
     */
    static svg(spec: ChartSpec): string {
        const list_series = spec.list_series.filter((series: ChartSeries) => series.list_values.length > 0);
        if (spec.list_labels.length === 0 || list_series.length === 0) {
            return `<svg class="chart" viewBox="0 0 ${SlideChart.WIDTH} ${SlideChart.HEIGHT}" role="img" aria-label="An empty chart"></svg>`;
        }
        const clean: ChartSpec = { ...spec, list_series };
        switch (spec.kind) {
            case "bar":
                return SlideChart.bars(clean);
            case "line":
            case "area":
                return SlideChart.lines(clean, spec.kind === "area");
            case "donut":
            case "pie":
                return SlideChart.donut(clean, spec.kind === "donut");
            default:
                return SlideChart.columns(clean);
        }
    }

    /**
     * A range that holds every value and zero, widened to round ticks.
     *
     * @param list_values - the values
     * @returns the range and its ticks
     */
    static scale(list_values: number[]): ChartScale {
        const low = Math.min(0, ...list_values);
        const high = Math.max(0, ...list_values);
        const span = high - low || 1;
        const raw_step = span / (SlideChart.TICK_COUNT - 1);
        const power = 10 ** Math.floor(Math.log10(raw_step));
        const list_steps = [1, 2, 2.5, 5, 10].map((factor: number) => factor * power);
        const step = list_steps.find((candidate: number) => candidate >= raw_step) ?? raw_step;
        const min = Math.floor(low / step) * step;
        const max = Math.max(Math.ceil(high / step) * step, min + step);
        const list_ticks: number[] = [];
        for (let tick = min; tick <= max + step / 2; tick += step) {
            list_ticks.push(Number(tick.toFixed(10)));
        }
        return { min, max, list_ticks };
    }

    private static columns(spec: ChartSpec): string {
        const has_legend = spec.list_series.length > 1;
        const top = has_legend ? SlideChart.LEGEND_BAND : 24;
        const left = SlideChart.AXIS_WIDTH;
        const plot_width = SlideChart.WIDTH - left - 8;
        const plot_height = SlideChart.HEIGHT - top - SlideChart.LABEL_BAND;
        const scale = SlideChart.scale(spec.list_series.flatMap((series: ChartSeries) => series.list_values));
        const y = (value: number): number => top + plot_height * (1 - (value - scale.min) / (scale.max - scale.min));
        const band = plot_width / spec.list_labels.length;
        const group_width = band * 0.72;
        const bar_width = group_width / spec.list_series.length;
        const show_values = spec.list_labels.length * spec.list_series.length <= SlideChart.VALUE_LABEL_MAX;
        const list_parts: string[] = [SlideChart.grid(scale, y, left, plot_width, spec)];
        spec.list_labels.forEach((label: string, label_index: number) => {
            const group_left = left + band * label_index + (band - group_width) / 2;
            spec.list_series.forEach((series: ChartSeries, series_index: number) => {
                const value = series.list_values[label_index] ?? 0;
                const bar_top = Math.min(y(value), y(0));
                const height = Math.max(Math.abs(y(value) - y(0)), 1);
                const x = group_left + bar_width * series_index + bar_width * 0.08;
                const width = bar_width * 0.84;
                const fill = SlideChart.fill(spec, series_index, label_index);
                const delay = SlideChart.delay(label_index * spec.list_series.length + series_index);
                const origin = value < 0 ? "top" : "bottom";
                list_parts.push(`<rect class="chart-bar" x="${SlideChart.n(x)}" y="${SlideChart.n(bar_top)}" width="${SlideChart.n(width)}" height="${SlideChart.n(height)}" rx="${SlideChart.n(Math.min(8, width / 4))}" fill="${fill}" style="transform-origin: center ${origin}; animation-delay: ${delay}ms"></rect>`);
                if (show_values) {
                    const text_y = value < 0 ? bar_top + height + SlideChart.VALUE_SIZE + 8 : bar_top - 12;
                    list_parts.push(`<text class="chart-value" x="${SlideChart.n(x + width / 2)}" y="${SlideChart.n(text_y)}" text-anchor="middle" style="animation-delay: ${delay + 240}ms">${SlideText.escape(SlideText.compact(value, spec.unit_prefix, spec.unit_suffix))}</text>`);
                }
            });
            list_parts.push(`<text class="chart-label${SlideChart.is_dimmed(spec, label_index) ? " is-dimmed" : ""}" x="${SlideChart.n(left + band * label_index + band / 2)}" y="${SlideChart.n(top + plot_height + 40)}" text-anchor="middle">${SlideText.escape(label)}</text>`);
        });
        if (has_legend) {
            list_parts.push(SlideChart.legend(spec.list_series, left));
        }
        return SlideChart.frame(list_parts, "A column chart");
    }

    private static bars(spec: ChartSpec): string {
        const has_legend = spec.list_series.length > 1;
        const top = has_legend ? SlideChart.LEGEND_BAND : 8;
        const left = SlideChart.BAR_LABEL_WIDTH;
        const right = 120;
        const plot_width = SlideChart.WIDTH - left - right;
        const plot_height = SlideChart.HEIGHT - top - 8;
        const scale = SlideChart.scale(spec.list_series.flatMap((series: ChartSeries) => series.list_values));
        const x = (value: number): number => left + plot_width * ((value - scale.min) / (scale.max - scale.min));
        const band = plot_height / spec.list_labels.length;
        const group_height = band * 0.7;
        const bar_height = group_height / spec.list_series.length;
        const list_parts: string[] = [];
        list_parts.push(`<line class="chart-axis" x1="${SlideChart.n(x(0))}" x2="${SlideChart.n(x(0))}" y1="${top}" y2="${top + plot_height}"></line>`);
        spec.list_labels.forEach((label: string, label_index: number) => {
            const group_top = top + band * label_index + (band - group_height) / 2;
            list_parts.push(`<text class="chart-label${SlideChart.is_dimmed(spec, label_index) ? " is-dimmed" : ""}" x="${left - 24}" y="${SlideChart.n(group_top + group_height / 2 + 8)}" text-anchor="end">${SlideText.escape(label)}</text>`);
            spec.list_series.forEach((series: ChartSeries, series_index: number) => {
                const value = series.list_values[label_index] ?? 0;
                const bar_left = Math.min(x(value), x(0));
                const width = Math.max(Math.abs(x(value) - x(0)), 1);
                const y = group_top + bar_height * series_index + bar_height * 0.08;
                const height = bar_height * 0.84;
                const delay = SlideChart.delay(label_index * spec.list_series.length + series_index);
                const origin = value < 0 ? "right" : "left";
                list_parts.push(`<rect class="chart-bar is-horizontal" x="${SlideChart.n(bar_left)}" y="${SlideChart.n(y)}" width="${SlideChart.n(width)}" height="${SlideChart.n(height)}" rx="${SlideChart.n(Math.min(8, height / 4))}" fill="${SlideChart.fill(spec, series_index, label_index)}" style="transform-origin: ${origin} center; animation-delay: ${delay}ms"></rect>`);
                const text_x = value < 0 ? bar_left - 14 : bar_left + width + 14;
                list_parts.push(`<text class="chart-value" x="${SlideChart.n(text_x)}" y="${SlideChart.n(y + height / 2 + 8)}" text-anchor="${value < 0 ? "end" : "start"}" style="animation-delay: ${delay + 240}ms">${SlideText.escape(SlideText.compact(value, spec.unit_prefix, spec.unit_suffix))}</text>`);
            });
        });
        if (has_legend) {
            list_parts.push(SlideChart.legend(spec.list_series, left));
        }
        return SlideChart.frame(list_parts, "A bar chart");
    }

    private static lines(spec: ChartSpec, is_area: boolean): string {
        const has_legend = spec.list_series.length > 1;
        const top = has_legend ? SlideChart.LEGEND_BAND : 24;
        const left = SlideChart.AXIS_WIDTH;
        const plot_width = SlideChart.WIDTH - left - 40;
        const plot_height = SlideChart.HEIGHT - top - SlideChart.LABEL_BAND;
        const scale = SlideChart.scale(spec.list_series.flatMap((series: ChartSeries) => series.list_values));
        const y = (value: number): number => top + plot_height * (1 - (value - scale.min) / (scale.max - scale.min));
        const count = spec.list_labels.length;
        const step = count > 1 ? plot_width / (count - 1) : 0;
        const x = (index: number): number => (count > 1 ? left + 20 + (step - 40 / (count - 1)) * index : left + plot_width / 2);
        const list_parts: string[] = [SlideChart.grid(scale, y, left, plot_width, spec)];
        spec.list_series.forEach((series: ChartSeries, series_index: number) => {
            const color = `var(--slide-series-${series_index + 1})`;
            const list_points = spec.list_labels.map((_label: string, index: number) => `${SlideChart.n(x(index))},${SlideChart.n(y(series.list_values[index] ?? 0))}`);
            if (is_area) {
                const first = x(0);
                const last = x(count - 1);
                list_parts.push(`<polygon class="chart-area" points="${SlideChart.n(first)},${SlideChart.n(y(0))} ${list_points.join(" ")} ${SlideChart.n(last)},${SlideChart.n(y(0))}" fill="${color}" style="animation-delay: ${SlideChart.delay(series_index) + 200}ms"></polygon>`);
            }
            list_parts.push(`<polyline class="chart-line" points="${list_points.join(" ")}" stroke="${color}" pathLength="1" style="animation-delay: ${SlideChart.delay(series_index)}ms"></polyline>`);
            if (count <= SlideChart.VALUE_LABEL_MAX) {
                spec.list_labels.forEach((_label: string, index: number) => {
                    const value = series.list_values[index] ?? 0;
                    const is_last = index === count - 1;
                    const is_highlight = spec.highlight === index;
                    list_parts.push(`<circle class="chart-dot${is_last || is_highlight ? " is-key" : ""}" cx="${SlideChart.n(x(index))}" cy="${SlideChart.n(y(value))}" r="${is_last || is_highlight ? 9 : 6}" fill="${color}" style="animation-delay: ${SlideChart.delay(series_index) + 500 + index * 30}ms"></circle>`);
                    if ((is_last || is_highlight) && spec.list_series.length <= 2) {
                        list_parts.push(`<text class="chart-value is-key" x="${SlideChart.n(x(index))}" y="${SlideChart.n(y(value) - 24)}" text-anchor="middle" style="animation-delay: ${SlideChart.delay(series_index) + 700}ms">${SlideText.escape(SlideText.compact(value, spec.unit_prefix, spec.unit_suffix))}</text>`);
                    }
                });
            }
        });
        const label_every = Math.max(1, Math.ceil(count / 12));
        spec.list_labels.forEach((label: string, index: number) => {
            if (index % label_every === 0 || index === count - 1) {
                list_parts.push(`<text class="chart-label${SlideChart.is_dimmed(spec, index) ? " is-dimmed" : ""}" x="${SlideChart.n(x(index))}" y="${SlideChart.n(top + plot_height + 40)}" text-anchor="middle">${SlideText.escape(label)}</text>`);
            }
        });
        if (has_legend) {
            list_parts.push(SlideChart.legend(spec.list_series, left));
        }
        return SlideChart.frame(list_parts, is_area ? "An area chart" : "A line chart");
    }

    private static donut(spec: ChartSpec, is_donut: boolean): string {
        const series = spec.list_series[0];
        const list_values = spec.list_labels.map((_label: string, index: number) => Math.max(0, series?.list_values[index] ?? 0));
        const total = list_values.reduce((sum: number, value: number) => sum + value, 0) || 1;
        const radius = SlideChart.HEIGHT / 2 - 30;
        const center_x = (SlideChart.WIDTH - SlideChart.DONUT_LEGEND_WIDTH) / 2 + 40;
        const center_y = SlideChart.HEIGHT / 2;
        const thickness = is_donut ? radius * 0.36 : radius;
        const ring = radius - thickness / 2;
        const circumference = 2 * Math.PI * ring;
        const list_parts: string[] = [`<g transform="rotate(-90 ${center_x} ${center_y})">`];
        let start = 0;
        list_values.forEach((value: number, index: number) => {
            const share = value / total;
            const length = Math.max(share * circumference - (is_donut && list_values.length > 1 ? 6 : 0), 0);
            const offset = -start * circumference;
            const color = SlideChart.slice_color(spec, index);
            list_parts.push(`<circle class="chart-slice" cx="${center_x}" cy="${center_y}" r="${SlideChart.n(ring)}" fill="none" stroke="${color}" stroke-width="${SlideChart.n(thickness)}" stroke-dasharray="${SlideChart.n(length)} ${SlideChart.n(circumference)}" stroke-dashoffset="${SlideChart.n(offset)}" style="animation-delay: ${SlideChart.delay(index)}ms"></circle>`);
            start += share;
        });
        list_parts.push("</g>");
        if (is_donut) {
            const highlight = spec.highlight !== null ? list_values[spec.highlight] : undefined;
            const middle = highlight !== undefined ? `${Math.round((highlight / total) * 100)}%` : SlideText.compact(total, spec.unit_prefix, spec.unit_suffix);
            const caption = highlight !== undefined ? spec.list_labels[spec.highlight ?? 0] ?? "" : "Total";
            list_parts.push(`<text class="chart-center" x="${center_x}" y="${center_y + 16}" text-anchor="middle">${SlideText.escape(middle)}</text>`);
            list_parts.push(`<text class="chart-center-label" x="${center_x}" y="${center_y + 60}" text-anchor="middle">${SlideText.escape(caption)}</text>`);
        }
        const legend_left = SlideChart.WIDTH - SlideChart.DONUT_LEGEND_WIDTH + 40;
        const row = Math.min(72, (SlideChart.HEIGHT - 40) / Math.max(list_values.length, 1));
        const legend_top = center_y - (row * list_values.length) / 2 + row / 2;
        list_values.forEach((value: number, index: number) => {
            const row_y = legend_top + row * index;
            const share = `${Math.round((value / total) * 100)}%`;
            list_parts.push(`<g class="chart-legend-row${SlideChart.is_dimmed(spec, index) ? " is-dimmed" : ""}" style="animation-delay: ${SlideChart.delay(index) + 300}ms">`
                + `<rect x="${legend_left}" y="${SlideChart.n(row_y - 12)}" width="24" height="24" rx="7" fill="${SlideChart.slice_color(spec, index)}"></rect>`
                + `<text class="chart-label is-legend" x="${legend_left + 44}" y="${SlideChart.n(row_y + 9)}">${SlideText.escape(spec.list_labels[index] ?? "")}</text>`
                + `<text class="chart-value is-legend" x="${SlideChart.WIDTH - 20}" y="${SlideChart.n(row_y + 9)}" text-anchor="end">${SlideText.escape(share)}</text>`
                + `</g>`);
        });
        return SlideChart.frame(list_parts, is_donut ? "A donut chart" : "A pie chart");
    }

    private static grid(scale: ChartScale, y: (value: number) => number, left: number, plot_width: number, spec: ChartSpec): string {
        return scale.list_ticks
            .map((tick: number) => {
                const class_name = tick === 0 ? "chart-axis" : "chart-grid";
                return `<line class="${class_name}" x1="${left}" x2="${SlideChart.n(left + plot_width)}" y1="${SlideChart.n(y(tick))}" y2="${SlideChart.n(y(tick))}"></line>`
                    + `<text class="chart-tick" x="${left - 20}" y="${SlideChart.n(y(tick) + 8)}" text-anchor="end">${SlideText.escape(SlideText.compact(tick, spec.unit_prefix, spec.unit_suffix))}</text>`;
            })
            .join("");
    }

    private static legend(list_series: ChartSeries[], left: number): string {
        let x = left;
        return list_series
            .map((series: ChartSeries, index: number) => {
                const markup = `<g class="chart-legend-row" style="animation-delay: ${200 + index * 60}ms"><rect x="${SlideChart.n(x)}" y="12" width="22" height="22" rx="6" fill="var(--slide-series-${index + 1})"></rect><text class="chart-label is-legend" x="${SlideChart.n(x + 34)}" y="31">${SlideText.escape(series.name)}</text></g>`;
                x += 34 + series.name.length * 14 + 48;
                return markup;
            })
            .join("");
    }

    private static fill(spec: ChartSpec, series_index: number, label_index: number): string {
        if (spec.highlight !== null && spec.list_series.length === 1) {
            return label_index === spec.highlight ? "var(--slide-accent)" : "var(--slide-line)";
        }
        return `var(--slide-series-${series_index + 1})`;
    }

    private static slice_color(spec: ChartSpec, index: number): string {
        if (spec.highlight !== null) {
            return index === spec.highlight ? "var(--slide-accent)" : `var(--slide-series-${2 + (index % 5)})`;
        }
        return `var(--slide-series-${(index % 6) + 1})`;
    }

    private static is_dimmed(spec: ChartSpec, label_index: number): boolean {
        return spec.highlight !== null && spec.highlight !== label_index;
    }

    private static delay(index: number): number {
        return Math.min(index, 20) * SlideChart.STAGGER_MS;
    }

    private static frame(list_parts: string[], label: string): string {
        return `<svg class="chart" viewBox="0 0 ${SlideChart.WIDTH} ${SlideChart.HEIGHT}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${label}">${list_parts.join("")}</svg>`;
    }

    private static n(value: number): string {
        return Number(value.toFixed(1)).toString();
    }
}
