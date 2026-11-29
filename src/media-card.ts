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

const REQUIRED_IMAGE_WIDTH = '1200';
const REQUIRED_IMAGE_HEIGHT = '630';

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
export function parseMediaCard(html: string): MediaCardResult {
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
  if (values.imageWidth !== REQUIRED_IMAGE_WIDTH) {
    missing.push(
      `og:image:width must be ${REQUIRED_IMAGE_WIDTH}, got ${values.imageWidth ?? '(missing)'}`,
    );
  }
  if (values.imageHeight !== REQUIRED_IMAGE_HEIGHT) {
    missing.push(
      `og:image:height must be ${REQUIRED_IMAGE_HEIGHT}, got ${values.imageHeight ?? '(missing)'}`,
    );
  }
  if (!values.twitterCard) missing.push('twitter:card is missing or empty');

  return { ok: missing.length === 0, missing, values };
}
