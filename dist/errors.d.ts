/**
 * Pure filtering for page-error collection: which console/page errors count.
 * Kept free of Playwright imports so the policy is unit-testable; the
 * Page-facing collector lives in checks.ts.
 */
export type PageErrorPattern = RegExp | string;
/** True when `text` matches any ignore pattern (substring or RegExp). */
export declare function isIgnoredError(text: string, ignore?: PageErrorPattern[]): boolean;
/** Filter a list of collected error strings down to the ones that count. */
export declare function filterPageErrors(errors: string[], ignore?: PageErrorPattern[]): string[];
//# sourceMappingURL=errors.d.ts.map