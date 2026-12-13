/**
 * LINK MEDIA CARD rule (Dawn standing rule, 2026-11-20): every Dawn product
 * ships the industry-standard link media card for all social/messaging
 * platforms — full Open Graph (title / description / dedicated 1200x630
 * og:image at an absolute URL) + twitter:card. A bare link with no card is a
 * launch-blocking defect. This module is the pure parser behind
 * `expectMediaCard`; it has no Playwright dependency so it can be unit-tested
 * and reused against any served HTML string.
 */
export interface MediaCardValues {
    title?: string;
    description?: string;
    image?: string;
    imageWidth?: string;
    imageHeight?: string;
    imageAlt?: string;
    twitterCard?: string;
}
export interface MediaCardResult {
    ok: boolean;
    /** Human-readable list of every requirement the HTML failed. */
    missing: string[];
    values: MediaCardValues;
}
export interface MediaCardOptions {
    /** Required `og:image:width`. Default 1200. */
    width?: number;
    /** Required `og:image:height`. Default 630. */
    height?: number;
    /** Require `twitter:card`. Default true. */
    requireTwitterCard?: boolean;
}
/** parseMediaCard / expectMediaCard defaults (the 1200x630 card every platform renders). */
export declare const DEFAULT_MEDIA_CARD_OPTIONS: Readonly<{
    width: 1200;
    height: 630;
    requireTwitterCard: true;
}>;
/** Extract every <meta> tag's attributes from an HTML string. */
export declare function parseMetaTags(html: string): Map<string, string>[];
/**
 * Check an HTML string against the LINK MEDIA CARD rule.
 * Returns every failure at once so a broken page reports the full list,
 * not one missing tag per test run.
 */
export declare function parseMediaCard(html: string, options?: MediaCardOptions): MediaCardResult;
//# sourceMappingURL=media-card.d.ts.map