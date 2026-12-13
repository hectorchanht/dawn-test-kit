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
export const DEFAULT_MEDIA_CARD_OPTIONS = Object.freeze({
  width: 1200,
  height: 630,
  requireTwitterCard: true,
});

function readAttrs(tag: string): Map<string, string> {
  const attrs = new Map<string, string>();
  const re = /([a-zA-Z:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(tag)) !== null) {
    const name = (m[1] ?? '').toLowerCase();
    attrs.set(name, m[2] ?? m[3] ?? '');
  }
  return attrs;
}

/** Extract every <meta> tag's attributes from an HTML string. */
export function parseMetaTags(html: string): Map<string, string>[] {
  const tags: Map<string, string>[] = [];
  const re = /<meta\b[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    tags.push(readAttrs(m[0]));
  }
  return tags;
}

function isAbsoluteHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Check an HTML string against the LINK MEDIA CARD rule.
 * Returns every failure at once so a broken page reports the full list,
 * not one missing tag per test run.
 */
export function parseMediaCard(html: string, options: MediaCardOptions = {}): MediaCardResult {
  const requiredWidth = String(options.width ?? DEFAULT_MEDIA_CARD_OPTIONS.width);
  const requiredHeight = String(options.height ?? DEFAULT_MEDIA_CARD_OPTIONS.height);
  const requireTwitterCard = options.requireTwitterCard ?? DEFAULT_MEDIA_CARD_OPTIONS.requireTwitterCard;
  const byKey = new Map<string, string>();
  for (const attrs of parseMetaTags(html)) {
    const key = attrs.get('property') ?? attrs.get('name');
    const content = attrs.get('content');
    if (key && content !== undefined && !byKey.has(key.toLowerCase())) {
      byKey.set(key.toLowerCase(), content);
    }
  }

  const values: MediaCardValues = {
    title: byKey.get('og:title'),
    description: byKey.get('og:description'),
    image: byKey.get('og:image'),
    imageWidth: byKey.get('og:image:width'),
    imageHeight: byKey.get('og:image:height'),
    imageAlt: byKey.get('og:image:alt'),
    twitterCard: byKey.get('twitter:card'),
  };

  const missing: string[] = [];
  if (!values.title) missing.push('og:title is missing or empty');
  if (!values.description) missing.push('og:description is missing or empty');
  if (!values.image) {
    missing.push('og:image is missing or empty');
  } else if (!isAbsoluteHttpUrl(values.image)) {
    missing.push(`og:image must be an absolute http(s) URL, got "${values.image}"`);
  }
  if (values.imageWidth !== requiredWidth) {
    missing.push(
      `og:image:width must be ${requiredWidth}, got ${values.imageWidth ?? '(missing)'}`,
    );
  }
  if (values.imageHeight !== requiredHeight) {
    missing.push(
      `og:image:height must be ${requiredHeight}, got ${values.imageHeight ?? '(missing)'}`,
    );
  }
  if (requireTwitterCard && !values.twitterCard) missing.push('twitter:card is missing or empty');

  return { ok: missing.length === 0, missing, values };
}
