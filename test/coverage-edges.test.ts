import { EventEmitter } from 'node:events';
import type { Page } from '@playwright/test';
import { describe, expect, it } from 'vitest';
import { watchPageErrors } from '../src/checks.js';
import { filterPageErrors, isIgnoredError } from '../src/errors.js';
import { parseMediaCard, parseMetaTags } from '../src/media-card.js';
import { evaluateOverflow } from '../src/overflow.js';

// Coverage burn 2026-12-07: edge paths of the pure cores and the page-error
// collector that the existing unit + e2e suites never reach.
//
// `it.fails` = a KNOWN BUG, pinned. The test body states the correct
// behaviour; vitest passes it while the bug exists and turns it red the day
// the bug is fixed — then drop `.fails`.

const CARD = [
  '<meta property="og:title" content="T">',
  '<meta property="og:description" content="D">',
  '<meta property="og:image" content="https://x.example/og.png">',
  '<meta property="og:image:width" content="1200">',
  '<meta property="og:image:height" content="630">',
  '<meta name="twitter:card" content="summary_large_image">',
].join('\n');

/* ------------------------------------------------------------------ */
/* parseMediaCard / parseMetaTags                                      */
/* ------------------------------------------------------------------ */

describe('parseMediaCard edges', () => {
  it('matches tag, attribute and key names case-insensitively', () => {
    const result = parseMediaCard(CARD.replace('<meta property="og:title" content="T">', '<META PROPERTY="OG:TITLE" CONTENT="X">'));
    expect(result.values.title).toBe('X');
    expect(result.ok).toBe(true);
  });

  it('first occurrence of a key wins over later duplicates', () => {
    const result = parseMediaCard(`${CARD}\n<meta property="og:title" content="second">`);
    expect(result.values.title).toBe('T');
  });

  it('an empty content attribute counts as missing', () => {
    const result = parseMediaCard(CARD.replace('content="T"', 'content=""'));
    expect(result.ok).toBe(false);
    expect(result.missing).toEqual(['og:title is missing or empty']);
  });

  it('a meta tag without content is skipped, so a later one with content is used', () => {
    const result = parseMediaCard(`<meta property="og:title">\n${CARD}`);
    expect(result.values.title).toBe('T');
  });

  it('rejects a non-http(s) og:image even when absolute', () => {
    for (const bad of ['ftp://x.example/og.png', 'data:image/png;base64,AAAA', '//x.example/og.png']) {
      const result = parseMediaCard(CARD.replace('https://x.example/og.png', bad));
      expect(result.ok, bad).toBe(false);
      expect(result.missing.join(' ')).toContain('absolute http(s) URL');
    }
  });

  it('accepts a plain http og:image', () => {
    expect(parseMediaCard(CARD.replace('https://', 'http://')).ok).toBe(true);
  });

  it('dimension check is an exact string match ("1200px" fails)', () => {
    const result = parseMediaCard(CARD.replace('content="1200"', 'content="1200px"'));
    expect(result.missing).toEqual(['og:image:width must be 1200, got 1200px']);
  });

  it('does not confuse data-content with content', () => {
    const [tag] = parseMetaTags('<meta data-content="x" property="og:title" content="Y">');
    expect(tag?.get('content')).toBe('Y');
    expect(tag?.get('data-content')).toBe('x');
  });

  // BUG 1: HTML minifiers (removeAttributeQuotes) emit unquoted attributes,
  // which are valid HTML. readAttrs only matches quoted values, so a complete
  // card is reported as entirely missing — a false launch-blocker.
  it.fails('BUG: reads unquoted attribute values', () => {
    const minified = CARD.replace(/"([^"\s>]*)"/g, '$1');
    expect(parseMediaCard(minified).ok).toBe(true);
  });

  // BUG 2: parseMetaTags uses /<meta\b[^>]*>/, so a ">" inside a quoted value
  // ends the tag early; the content attribute is lost and reported missing.
  it.fails('BUG: a ">" inside a quoted content value does not truncate the tag', () => {
    const result = parseMediaCard(CARD.replace('content="D"', 'content="Before > after"'));
    expect(result.values.description).toBe('Before > after');
  });

  // BUG 3: whitespace-only values pass the "missing or empty" check, so a
  // card that renders as blank text on every platform passes.
  it.fails('BUG: a whitespace-only og:title counts as empty', () => {
    const result = parseMediaCard(CARD.replace('content="T"', 'content="   "'));
    expect(result.ok).toBe(false);
  });

  // BUG 4: tags inside HTML comments are parsed as live tags. A commented-out
  // card makes a page with NO live card pass (false pass), and a stale
  // commented tag wins over the live one (first-wins).
  it.fails('BUG: meta tags inside HTML comments are ignored', () => {
    expect(parseMediaCard(`<!--\n${CARD}\n-->`).ok).toBe(false);
  });

  // BUG 5 (minor): values are returned raw, entities not decoded, so callers
  // asserting on card.values see "&amp;" instead of "&".
  it.fails('BUG: decodes HTML entities in values', () => {
    const result = parseMediaCard(CARD.replace('content="T"', 'content="Tom &amp; Jerry"'));
    expect(result.values.title).toBe('Tom & Jerry');
  });
});

/* ------------------------------------------------------------------ */
/* filterPageErrors / isIgnoredError                                   */
/* ------------------------------------------------------------------ */

describe('page error filtering edges', () => {
  it('no ignore list: nothing is ignored', () => {
    expect(isIgnoredError('anything')).toBe(false);
    expect(filterPageErrors([])).toEqual([]);
  });

  it('string patterns are case-sensitive substrings, not regex source', () => {
    expect(isIgnoredError('console: Favicon 404', ['favicon'])).toBe(false);
    expect(isIgnoredError('console: a.b', ['a.b'])).toBe(true);
    expect(isIgnoredError('console: axb', ['a.b'])).toBe(false);
  });

  // BUG 6: RegExp.test on a /g (or /y) regex is stateful via lastIndex, so the
  // same ignore pattern matches one error and then misses the next identical
  // one. Users copy /.../g from elsewhere; the check then fails intermittently
  // on errors they explicitly ignored.
  it.fails('BUG: a global-flag regex ignores every matching error, not every other one', () => {
    expect(filterPageErrors(['a x', 'b x', 'c x'], [/x/g])).toEqual([]);
  });
});

/* ------------------------------------------------------------------ */
/* evaluateOverflow                                                    */
/* ------------------------------------------------------------------ */

describe('evaluateOverflow edges', () => {
  it('message omits the offender clause when none were found', () => {
    const result = evaluateOverflow({ scrollWidth: 400, innerWidth: 360, offenders: [] });
    expect(result.ok).toBe(false);
    expect(result.message).not.toContain('Offending');
    expect(result.message).toContain('(tolerance 0px)');
  });

  it('excess is reported after tolerance; negative when there is room', () => {
    expect(evaluateOverflow({ scrollWidth: 370, innerWidth: 360, offenders: [] }, 4).excess).toBe(6);
    expect(evaluateOverflow({ scrollWidth: 300, innerWidth: 360, offenders: [] }).excess).toBe(-60);
  });

  it('lists every offender in order', () => {
    const result = evaluateOverflow({ scrollWidth: 500, innerWidth: 360, offenders: ['a#x', 'div.y'] });
    expect(result.message).toContain('Offending elements: a#x, div.y.');
  });
});

/* ------------------------------------------------------------------ */
/* watchPageErrors (collector) against a fake Page                     */
/* ------------------------------------------------------------------ */

function fakePage() {
  const emitter = new EventEmitter();
  const page = {
    on: (event: string, fn: (...args: unknown[]) => void) => emitter.on(event, fn),
    off: (event: string, fn: (...args: unknown[]) => void) => emitter.off(event, fn),
  } as unknown as Page;
  const consoleMsg = (type: string, text: string) =>
    emitter.emit('console', { type: () => type, text: () => text });
  const pageError = (message: string) => emitter.emit('pageerror', new Error(message));
  return { page, emitter, consoleMsg, pageError };
}

describe('watchPageErrors collector', () => {
  it('collects console errors and page errors, ignores other console types', () => {
    const { page, consoleMsg, pageError } = fakePage();
    const collector = watchPageErrors(page);
    consoleMsg('warning', 'just a warning');
    consoleMsg('log', 'hello');
    consoleMsg('error', 'boom');
    pageError('uncaught');
    expect(collector.errors).toEqual(['console: boom', 'pageerror: uncaught']);
    expect(() => collector.assertNone()).toThrow(/2 occurred/);
  });

  it('assertNone passes when nothing was collected, and applies ignore', () => {
    const { page, consoleMsg } = fakePage();
    const collector = watchPageErrors(page, { ignore: [/favicon/] });
    collector.assertNone();
    consoleMsg('error', 'GET /favicon.ico 404');
    expect(collector.errors).toHaveLength(1); // errors stays unfiltered
    collector.assertNone();
  });

  it('detach removes both listeners; later errors are not collected', () => {
    const { page, emitter, consoleMsg, pageError } = fakePage();
    const collector = watchPageErrors(page);
    collector.detach();
    expect(emitter.listenerCount('console')).toBe(0);
    expect(emitter.listenerCount('pageerror')).toBe(0);
    consoleMsg('error', 'late');
    pageError('late');
    expect(collector.errors).toEqual([]);
  });
});
