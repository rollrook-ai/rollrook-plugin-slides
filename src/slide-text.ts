/**
 * How a slide's plain text becomes markup: every character escaped, then
 * `**bold**`, `*italic*`, `` `code` `` and line breaks, and nothing else, so
 * a field never carries markup of its own.
 */
export class SlideText {
    static readonly map_entities: Record<string, string> = {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        "\"": "&quot;",
        "'": "&#39;",
    };

    static readonly THOUSAND = 1000;

    static readonly MILLION = 1_000_000;

    static readonly BILLION = 1_000_000_000;

    /**
     * @param text - any text
     * @returns it safe to put in markup, as text or an attribute's value
     */
    static escape(text: string): string {
        return text.replace(/[&<>"']/g, (character: string) => SlideText.map_entities[character] ?? character);
    }

    /**
     * @param text - one line or a few of a slide's text
     * @returns its markup, with emphasis and line breaks
     */
    static inline(text: string): string {
        const list_parts = SlideText.escape(text).split(/(`[^`\n]+`)/g);
        return list_parts
            .map((part: string) => {
                if (part.length > 2 && part.startsWith("`") && part.endsWith("`")) {
                    return `<code>${part.slice(1, -1)}</code>`;
                }
                return part
                    .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
                    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>")
                    .replace(/\n/g, "<br>");
            })
            .join("");
    }

    /**
     * @param text - a body of text, paragraphs split by a blank line
     * @returns its paragraphs' markup
     */
    static paragraphs(text: string): string {
        return text
            .split(/\n\s*\n/)
            .map((paragraph: string) => paragraph.trim())
            .filter((paragraph: string) => paragraph !== "")
            .map((paragraph: string) => `<p>${SlideText.inline(paragraph)}</p>`)
            .join("");
    }

    /**
     * @param value - a chart's number
     * @param prefix - put before it
     * @param suffix - put after it
     * @returns it short, as `1.2k` or `3.4M`
     */
    static compact(value: number, prefix: string, suffix: string): string {
        const magnitude = Math.abs(value);
        let text: string;
        if (magnitude >= SlideText.BILLION) {
            text = `${SlideText.trim_number(value / SlideText.BILLION)}B`;
        } else if (magnitude >= SlideText.MILLION) {
            text = `${SlideText.trim_number(value / SlideText.MILLION)}M`;
        } else if (magnitude >= SlideText.THOUSAND * 10) {
            text = `${SlideText.trim_number(value / SlideText.THOUSAND)}k`;
        } else {
            text = SlideText.trim_number(value);
        }
        const sign = text.startsWith("-") ? "-" : "";
        return `${sign}${prefix}${sign === "" ? text : text.slice(1)}${suffix}`;
    }

    private static trim_number(value: number): string {
        const magnitude = Math.abs(value);
        const digits = magnitude >= 100 || Number.isInteger(value) ? 0 : magnitude >= 10 ? 1 : 2;
        return Number(value.toFixed(digits)).toString();
    }
}
