import { describe, expect, it } from 'vitest';
import { evaluateOverflow } from '../src/overflow.js';
import { filterPageErrors, isIgnoredError } from '../src/errors.js';

describe('evaluateOverflow', () => {
  it('passes when scrollWidth fits the viewport', () => {
    expect(evaluateOverflow({ scrollWidth: 360, innerWidth: 360, offenders: [] }).ok).toBe(true);
    expect(evaluateOverflow({ scrollWidth: 320, innerWidth: 360, offenders: [] }).ok).toBe(true);
  });

  it('fails when content is wider than the viewport, naming offenders', () => {
    const result = evaluateOverflow({
      scrollWidth: 500,
      innerWidth: 360,
      offenders: ['div.wide-banner'],
    });
    expect(result.ok).toBe(false);
    expect(result.excess).toBe(140);
    expect(result.message).toContain('div.wide-banner');
    expect(result.message).toContain('500');
  });

  it('tolerance absorbs rounding only', () => {
    expect(
      evaluateOverflow({ scrollWidth: 361, innerWidth: 360, offenders: [] }, 1).ok,
    ).toBe(true);
    expect(
      evaluateOverflow({ scrollWidth: 362, innerWidth: 360, offenders: [] }, 1).ok,
    ).toBe(false);
  });
});

describe('page error filtering', () => {
  it('matches substrings and regexes', () => {
    expect(isIgnoredError('console: favicon 404', ['favicon'])).toBe(true);
    expect(isIgnoredError('pageerror: ResizeObserver loop', [/ResizeObserver/])).toBe(true);
    expect(isIgnoredError('pageerror: real bug', ['favicon'])).toBe(false);
  });

  it('filters a list down to the errors that count', () => {
    expect(
      filterPageErrors(['console: noise', 'pageerror: boom'], ['noise']),
    ).toEqual(['pageerror: boom']);
    expect(filterPageErrors(['pageerror: boom'])).toEqual(['pageerror: boom']);
  });
});
