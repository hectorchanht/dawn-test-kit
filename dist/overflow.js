/**
 * NO STRETCH rule (Dawn standing rule, 2026-11-20): content never pushes a
 * component or the page past the viewport. The page-level form of the rule is
 * a hard invariant at the fleet's narrowest phone width (360px): the
 * document's scrollWidth must never exceed the window's innerWidth.
 * This module is the pure decision behind `expectNoHorizontalOverflow`.
 */
/**
 * Decide pass/fail from a measurement. `tolerance` (default 0) absorbs
 * sub-pixel rounding only; the rule itself is strict.
 */
export function evaluateOverflow(measurement, tolerance = 0) {
    const excess = measurement.scrollWidth - measurement.innerWidth - tolerance;
    if (excess <= 0) {
        return { ok: true, excess, message: 'no horizontal overflow' };
    }
    const offenderText = measurement.offenders.length > 0
        ? ` Offending elements: ${measurement.offenders.join(', ')}.`
        : '';
    return {
        ok: false,
        excess,
        message: `Horizontal overflow: document scrollWidth ${measurement.scrollWidth}px ` +
            `exceeds viewport innerWidth ${measurement.innerWidth}px by ${excess}px ` +
            `(tolerance ${tolerance}px).${offenderText}`,
    };
}
//# sourceMappingURL=overflow.js.map