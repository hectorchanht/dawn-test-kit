/**
 * NO STRETCH rule (Dawn standing rule, 2026-11-20): content never pushes a
 * component or the page past the viewport. The page-level form of the rule is
 * a hard invariant at the fleet's narrowest phone width (360px): the
 * document's scrollWidth must never exceed the window's innerWidth.
 * This module is the pure decision behind `expectNoHorizontalOverflow`.
 */
export interface OverflowMeasurement {
    scrollWidth: number;
    innerWidth: number;
    /** Selectors/descriptors of elements sticking out past the viewport. */
    offenders: string[];
}
export interface OverflowResult {
    ok: boolean;
    /** scrollWidth - innerWidth, after tolerance. <= 0 means no overflow. */
    excess: number;
    message: string;
}
/**
 * Decide pass/fail from a measurement. `tolerance` (default 0) absorbs
 * sub-pixel rounding only; the rule itself is strict.
 */
export declare function evaluateOverflow(measurement: OverflowMeasurement, tolerance?: number): OverflowResult;
//# sourceMappingURL=overflow.d.ts.map