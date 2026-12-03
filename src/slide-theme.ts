import type { AccentName, DeckTheme, TypefaceName } from "./deck-model.js";

/** Whether RollRook shows light or dark; slides follow it. */
export type Scheme = "light" | "dark";

/** One accent's two tones, and the text drawn on each. */
export interface AccentTones {
    light: string;
    dark: string;
    on_light: string;
    on_dark: string;
}

/**
 * The colors and type every slide is drawn with, as CSS variables: black
 * on white while RollRook is light, white on black while it is dark, the
 * deck's accent in the tone that reads on each. Both schemes are written
 * into each slide's page so a theme change only flips `data-scheme` on its
 * root, keeping the slide's state and animations.
 */
export class SlideTheme {
    static readonly WIDTH = 1920;

    static readonly HEIGHT = 1080;

    static readonly map_accents: Record<AccentName, AccentTones> = {
        ink: { light: "#0b0b0c", dark: "#f5f5f7", on_light: "#ffffff", on_dark: "#000000" },
        iris: { light: "#4f46e5", dark: "#a5a1ff", on_light: "#ffffff", on_dark: "#0b0a1f" },
        ocean: { light: "#0565c8", dark: "#6cc0ff", on_light: "#ffffff", on_dark: "#03182b" },
        jade: { light: "#0b8a62", dark: "#56dcb1", on_light: "#ffffff", on_dark: "#032419" },
        rose: { light: "#cf2f62", dark: "#ff8aab", on_light: "#ffffff", on_dark: "#2b0612" },
        plum: { light: "#8a3fb3", dark: "#d7a4f7", on_light: "#ffffff", on_dark: "#1f0a2b" },
    };

    static readonly map_accent_names: Record<AccentName, string> = {
        ink: "Ink",
        iris: "Iris",
        ocean: "Ocean",
        jade: "Jade",
        rose: "Rose",
        plum: "Plum",
    };

    static readonly map_typefaces: Record<TypefaceName, string> = {
        sans: `-apple-system, BlinkMacSystemFont, "SF Pro Display", "Helvetica Neue", Helvetica, Arial, sans-serif`,
        serif: `"New York", ui-serif, "Iowan Old Style", Georgia, "Times New Roman", serif`,
        rounded: `ui-rounded, "SF Pro Rounded", -apple-system, BlinkMacSystemFont, "Helvetica Neue", sans-serif`,
        mono: `ui-monospace, "SF Mono", Menlo, Consolas, monospace`,
    };

    static readonly map_typeface_names: Record<TypefaceName, string> = {
        sans: "Sans",
        serif: "Serif",
        rounded: "Rounded",
        mono: "Mono",
    };

    static readonly MONO = `ui-monospace, "SF Mono", Menlo, Consolas, monospace`;

    /** Every variable a slide's own CSS and script may use, for the skill and the tools. */
    static readonly LIST_VARIABLES = [
        "--slide-bg",
        "--slide-fg",
        "--slide-muted",
        "--slide-subtle",
        "--slide-line",
        "--slide-surface",
        "--slide-accent",
        "--slide-on-accent",
        "--slide-accent-soft",
        "--slide-series-1",
        "--slide-series-2",
        "--slide-series-3",
        "--slide-series-4",
        "--slide-series-5",
        "--slide-series-6",
        "--slide-font",
        "--slide-mono",
    ];

    /**
     * @param accent - an accent
     * @param scheme - light or dark
     * @returns the accent's tone in that scheme
     */
    static accent_color(accent: AccentName, scheme: Scheme): string {
        const tones = SlideTheme.map_accents[accent];
        return scheme === "dark" ? tones.dark : tones.light;
    }

    /**
     * The variables of both schemes for a deck, as CSS rules on the slide page's root.
     *
     * @param theme - the deck's theme
     * @returns the CSS
     */
    static variables(theme: DeckTheme): string {
        const tones = SlideTheme.map_accents[theme.accent];
        const font = SlideTheme.map_typefaces[theme.typeface];
        return [
            `:root {`,
            `  --slide-font: ${font};`,
            `  --slide-mono: ${SlideTheme.MONO};`,
            `}`,
            SlideTheme.scheme_rule("light", tones.light, tones.on_light),
            SlideTheme.scheme_rule("dark", tones.dark, tones.on_dark),
        ].join("\n");
    }

    private static scheme_rule(scheme: Scheme, accent: string, on_accent: string): string {
        const is_dark = scheme === "dark";
        const background = is_dark ? "#000000" : "#ffffff";
        const foreground = is_dark ? "#ffffff" : "#000000";
        return [
            `:root[data-scheme="${scheme}"] {`,
            `  color-scheme: ${scheme};`,
            `  --slide-bg: ${background};`,
            `  --slide-fg: ${foreground};`,
            `  --slide-muted: color-mix(in srgb, ${foreground} ${is_dark ? 66 : 62}%, ${background});`,
            `  --slide-subtle: color-mix(in srgb, ${foreground} ${is_dark ? 38 : 34}%, ${background});`,
            `  --slide-line: color-mix(in srgb, ${foreground} ${is_dark ? 18 : 12}%, ${background});`,
            `  --slide-surface: color-mix(in srgb, ${foreground} ${is_dark ? 8 : 4}%, ${background});`,
            `  --slide-accent: ${accent};`,
            `  --slide-on-accent: ${on_accent};`,
            `  --slide-accent-fill: ${accent};`,
            `  --slide-accent-soft: color-mix(in srgb, ${accent} ${is_dark ? 22 : 14}%, ${background});`,
            `  --slide-series-1: ${accent};`,
            `  --slide-series-2: color-mix(in srgb, ${foreground} 72%, ${background});`,
            `  --slide-series-3: color-mix(in srgb, ${accent} 55%, ${background});`,
            `  --slide-series-4: color-mix(in srgb, ${foreground} 42%, ${background});`,
            `  --slide-series-5: color-mix(in srgb, ${accent} 30%, ${background});`,
            `  --slide-series-6: color-mix(in srgb, ${foreground} 22%, ${background});`,
            `}`,
        ].join("\n");
    }
}
