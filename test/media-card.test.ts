import { describe, expect, it } from 'vitest';
import { parseMediaCard, parseMetaTags } from '../src/media-card.js';

const GOOD = `<!doctype html>
<html><head>
<meta charset="utf-8">
<title>Fixture</title>
<meta property="og:title" content="Fixture App">
<meta property="og:description" content="A fixture description.">
<meta property="og:type" content="website">
<meta property="og:url" content="https://fixture.example/">
<meta property="og:image" content="https://fixture.example/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Fixture App cover">
<meta name="twitter:card" content="summary_large_image">
</head><body></body></html>`;

describe('parseMetaTags', () => {
  it('reads property and content in either attribute order', () => {
    const tags = parseMetaTags(
      `<meta content="X" property="og:title"><meta name='twitter:card' content='summary'>`,
    );
    expect(tags).toHaveLength(2);
    expect(tags[0]?.get('property')).toBe('og:title');
    expect(tags[0]?.get('content')).toBe('X');
    expect(tags[1]?.get('name')).toBe('twitter:card');
  });
});

describe('parseMediaCard', () => {
  it('passes a complete card', () => {
    const result = parseMediaCard(GOOD);
    expect(result.ok).toBe(true);
    expect(result.missing).toEqual([]);
    expect(result.values.title).toBe('Fixture App');
    expect(result.values.twitterCard).toBe('summary_large_image');
  });

  it('fails a page with no card at all, listing every gap', () => {
    const result = parseMediaCard('<html><head><title>x</title></head></html>');
    expect(result.ok).toBe(false);
    expect(result.missing.length).toBeGreaterThanOrEqual(5);
    expect(result.missing.join(' ')).toContain('og:title');
    expect(result.missing.join(' ')).toContain('twitter:card');
  });

  it('rejects a relative og:image URL', () => {
    const result = parseMediaCard(GOOD.replace('https://fixture.example/og.png', '/og.png'));
    expect(result.ok).toBe(false);
    expect(result.missing.join(' ')).toContain('absolute');
  });

  it('rejects wrong og:image dimensions', () => {
    const result = parseMediaCard(
      GOOD.replace('content="1200"', 'content="800"').replace('content="630"', 'content="800"'),
    );
    expect(result.ok).toBe(false);
    expect(result.missing.join(' ')).toContain('og:image:width');
    expect(result.missing.join(' ')).toContain('og:image:height');
  });

  it('rejects missing twitter:card only for that reason', () => {
    const result = parseMediaCard(GOOD.replace(/<meta name="twitter:card"[^>]*>/, ''));
    expect(result.ok).toBe(false);
    expect(result.missing).toEqual(['twitter:card is missing or empty']);
  });
});

describe('parseMediaCard options (config surface, conv-458)', () => {
  it('DEFAULT_MEDIA_CARD_OPTIONS is frozen and is what the parser enforces', async () => {
    const { DEFAULT_MEDIA_CARD_OPTIONS: d } = await import('../src/media-card.js');
    expect(Object.isFrozen(d)).toBe(true);
    expect(d).toEqual({ width: 1200, height: 630, requireTwitterCard: true });
    expect(parseMediaCard(GOOD).ok).toBe(true);
    expect(parseMediaCard(GOOD, { ...d }).ok).toBe(true);
  });

  it('width/height override the required image size', () => {
    const square = GOOD.replace('content="1200"', 'content="800"').replace('content="630"', 'content="800"');
    expect(parseMediaCard(square).ok).toBe(false);
    expect(parseMediaCard(square, { width: 800, height: 800 }).ok).toBe(true);
    expect(parseMediaCard(GOOD, { width: 800, height: 800 }).missing).toContain(
      'og:image:width must be 800, got 1200',
    );
  });

  it('requireTwitterCard: false drops only the twitter:card requirement', () => {
    const noTwitter = GOOD.replace(/<meta name="twitter:card"[^>]*>/, '');
    expect(parseMediaCard(noTwitter).ok).toBe(false);
    expect(parseMediaCard(noTwitter, { requireTwitterCard: false }).ok).toBe(true);
  });
});
