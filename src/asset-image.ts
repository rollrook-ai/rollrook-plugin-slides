import { SlidesError } from "./slides-error.js";

/** A picture ready to keep: its data URL, kind and size in pixels. */
export interface PreparedImage {
    data_url: string;
    mime: string;
    width: number;
    height: number;
}

/**
 * Turns a picture as given (a data URL, or SVG markup) into one fit to keep
 * with a deck: only picture formats, a large photo scaled down so its long
 * side is at most `MAX_SIDE`, and never more than `MAX_CHARACTERS` of data
 * URL. SVG is kept as written; a slide shows it in an `<img>`, where its
 * scripts never run.
 */
export class AssetImage {
    static readonly MAX_SIDE = 2400;

    static readonly MAX_CHARACTERS = 4_000_000;

    static readonly JPEG_QUALITY = 0.86;

    static readonly LIST_MIMES = ["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif", "image/svg+xml"];

    static readonly LIST_SCALABLE = ["image/png", "image/jpeg", "image/webp"];

    static readonly DEFAULT_SVG_SIDE = 1200;

    /**
     * @param data_url - a picture as a data URL
     * @returns the mime type it declares
     * @throws SlidesError when it is not a picture's data URL
     */
    static mime_of(data_url: string): string {
        const match = /^data:([a-z0-9.+/-]+)(;[^,]*)?,/i.exec(data_url);
        const mime = match?.[1]?.toLowerCase();
        if (mime === undefined || !AssetImage.LIST_MIMES.includes(mime)) {
            throw new SlidesError("a picture is a data URL of PNG, JPEG, GIF, WebP, AVIF or SVG");
        }
        return mime;
    }

    /**
     * @param svg - SVG markup
     * @returns it as a data URL
     * @throws SlidesError when it is not SVG
     */
    static svg_data_url(svg: string): string {
        const trimmed = svg.trim();
        if (!/^(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(trimmed)) {
            throw new SlidesError("svg must be SVG markup starting with <svg");
        }
        const markup = /\sxmlns=/.test(trimmed.slice(0, trimmed.indexOf(">"))) ? trimmed : trimmed.replace(/<svg/i, `<svg xmlns="http://www.w3.org/2000/svg"`);
        return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
    }

    /**
     * @param svg - SVG markup
     * @returns its size from `width` and `height`, else its `viewBox`
     */
    static svg_size(svg: string): { width: number; height: number } {
        const open = /<svg[^>]*>/i.exec(svg)?.[0] ?? "";
        const width = Number.parseFloat(/\swidth="([\d.]+)/.exec(open)?.[1] ?? "");
        const height = Number.parseFloat(/\sheight="([\d.]+)/.exec(open)?.[1] ?? "");
        if (width > 0 && height > 0) {
            return { width, height };
        }
        const list_box = (/\sviewBox="([^"]+)"/.exec(open)?.[1] ?? "").trim().split(/[\s,]+/).map(Number);
        const box_width = list_box[2] ?? 0;
        const box_height = list_box[3] ?? 0;
        if (box_width > 0 && box_height > 0) {
            return { width: box_width, height: box_height };
        }
        return { width: AssetImage.DEFAULT_SVG_SIDE, height: AssetImage.DEFAULT_SVG_SIDE };
    }

    /**
     * Ready a picture to keep, scaling a large photo down where the page can.
     *
     * @param data_url - the picture as a data URL
     * @returns the picture to keep
     * @throws SlidesError when it is not a picture, cannot be read, or is still too large
     */
    static async prepare(data_url: string): Promise<PreparedImage> {
        const mime = AssetImage.mime_of(data_url);
        if (mime === "image/svg+xml") {
            const comma = data_url.indexOf(",");
            const header = data_url.slice(0, comma);
            const body = data_url.slice(comma + 1);
            const svg = header.endsWith(";base64") ? AssetImage.decode_base64(body) : decodeURIComponent(body);
            const size = AssetImage.svg_size(svg);
            return AssetImage.checked({ data_url, mime, width: size.width, height: size.height });
        }
        if (typeof createImageBitmap !== "function" || typeof document === "undefined") {
            return AssetImage.checked({ data_url, mime, width: 0, height: 0 });
        }
        const blob = await (await fetch(data_url)).blob();
        let bitmap: ImageBitmap;
        try {
            bitmap = await createImageBitmap(blob);
        } catch (err: unknown) {
            throw new SlidesError(`the picture cannot be read: ${err instanceof Error ? err.message : String(err)}`);
        }
        try {
            const long_side = Math.max(bitmap.width, bitmap.height);
            if (long_side <= AssetImage.MAX_SIDE || !AssetImage.LIST_SCALABLE.includes(mime)) {
                return AssetImage.checked({ data_url, mime, width: bitmap.width, height: bitmap.height });
            }
            const scale = AssetImage.MAX_SIDE / long_side;
            const canvas = document.createElement("canvas");
            canvas.width = Math.round(bitmap.width * scale);
            canvas.height = Math.round(bitmap.height * scale);
            const context = canvas.getContext("2d");
            if (context === null) {
                return AssetImage.checked({ data_url, mime, width: bitmap.width, height: bitmap.height });
            }
            context.imageSmoothingQuality = "high";
            context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            const out_mime = mime === "image/png" ? "image/png" : "image/jpeg";
            const scaled = canvas.toDataURL(out_mime, AssetImage.JPEG_QUALITY);
            return AssetImage.checked({ data_url: scaled, mime: out_mime, width: canvas.width, height: canvas.height });
        } finally {
            bitmap.close();
        }
    }

    private static checked(image: PreparedImage): PreparedImage {
        if (image.data_url.length > AssetImage.MAX_CHARACTERS) {
            throw new SlidesError(`the picture is larger than ${Math.round(AssetImage.MAX_CHARACTERS / 1_000_000)} MB as a data URL`);
        }
        return image;
    }

    private static decode_base64(text: string): string {
        try {
            const binary = atob(text);
            return new TextDecoder().decode(Uint8Array.from(binary, (character: string) => character.charCodeAt(0)));
        } catch (err: unknown) {
            if (err instanceof DOMException) {
                throw new SlidesError("the picture's base64 is malformed");
            }
            throw err;
        }
    }
}
