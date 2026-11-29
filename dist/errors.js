/**
 * Pure filtering for page-error collection: which console/page errors count.
 * Kept free of Playwright imports so the policy is unit-testable; the
 * Page-facing collector lives in checks.ts.
 */
/** True when `text` matches any ignore pattern (substring or RegExp). */
export function isIgnoredError(text, ignore = []) {
    return ignore.some((pattern) => typeof pattern === 'string' ? text.includes(pattern) : pattern.test(text));
}
/** Filter a list of collected error strings down to the ones that count. */
export function filterPageErrors(errors, ignore = []) {
    return errors.filter((text) => !isIgnoredError(text, ignore));
}
//# sourceMappingURL=errors.js.map