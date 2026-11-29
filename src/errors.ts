/**
 * Pure filtering for page-error collection: which console/page errors count.
 * Kept free of Playwright imports so the policy is unit-testable; the
 * Page-facing collector lives in checks.ts.
 */

export type PageErrorPattern = RegExp | string;

/** True when `text` matches any ignore pattern (substring or RegExp). */
export function isIgnoredError(text: string, ignore: PageErrorPattern[] = []): boolean {
  return ignore.some((pattern) =>
    typeof pattern === 'string' ? text.includes(pattern) : pattern.test(text),
  );
}

/** Filter a list of collected error strings down to the ones that count. */
export function filterPageErrors(
  errors: string[],
  ignore: PageErrorPattern[] = [],
): string[] {
  return errors.filter((text) => !isIgnoredError(text, ignore));
}
