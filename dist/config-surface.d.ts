export interface ConfigSurfaceOptions {
    /** Export names that count as an options type. */
    optionsTypePattern?: RegExp;
    /** Export names that count as a defaults value. */
    defaultsPattern?: RegExp;
    /**
     * Defaults exports that hold OPTION defaults (as opposed to data tables such
     * as DEFAULT_LANG_NAMES): at least one is required, and each of its keys must
     * be documented in the README.
     */
    optionDefaultsPattern?: RegExp;
    /** README heading that must introduce the options. */
    readmeHeadingPattern?: RegExp;
    /** Require every key of every defaults object to appear in the README as `key`. */
    requireReadmeKeys?: boolean;
    /** Minimum length of an opt-out reason after "none". */
    optOutMinReason?: number;
}
export declare const DEFAULT_CONFIG_SURFACE_OPTIONS: Readonly<Required<ConfigSurfaceOptions>>;
export interface ConfigSurfaceInput {
    /** The package.json object. */
    pkg: Record<string, unknown>;
    /** Names exported by the type entry (see collectDtsExports). */
    typeExports: string[];
    /** The runtime entry's namespace object. */
    runtime: Record<string, unknown>;
    /** README text ('' when absent). */
    readme: string;
}
export interface ConfigSurfaceResult {
    ok: boolean;
    /** Set when the package opted out; the reason it gave. */
    optOut?: string;
    optionsTypes: string[];
    defaults: string[];
    problems: string[];
}
/** Pure decision: does this package expose a config surface? */
export declare function evaluateConfigSurface(input: ConfigSurfaceInput, options?: ConfigSurfaceOptions): ConfigSurfaceResult;
/** Names a .d.ts entry exports, following relative re-exports. */
export declare function collectDtsExports(file: string, seen?: Set<string>): string[];
/** Resolve a package's type and runtime entry files from its package.json. */
export declare function packageEntries(pkgDir: string, pkg: Record<string, unknown>): {
    types?: string;
    runtime?: string;
};
/** Check a built package directory (what npm would ship). */
export declare function checkConfigSurface(pkgDir: string, options?: ConfigSurfaceOptions): Promise<ConfigSurfaceResult>;
/** Human-readable report line(s). */
export declare function formatConfigSurface(name: string, r: ConfigSurfaceResult): string;
//# sourceMappingURL=config-surface.d.ts.map