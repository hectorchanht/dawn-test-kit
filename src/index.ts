export { createConfig, DEFAULT_CONFIG_OPTIONS, type DawnTestKitConfigOptions } from './config.js';
export {
  checkConfigSurface,
  collectDtsExports,
  DEFAULT_CONFIG_SURFACE_OPTIONS,
  evaluateConfigSurface,
  formatConfigSurface,
  packageEntries,
  type ConfigSurfaceInput,
  type ConfigSurfaceOptions,
  type ConfigSurfaceResult,
} from './config-surface.js';
export {
  expectMediaCard,
  expectNoHorizontalOverflow,
  expectNoPageErrors,
  expectThemeScope,
  watchPageErrors,
  type NoHorizontalOverflowOptions,
  type PageErrorCollector,
  type PageErrorOptions,
  type ThemeScopeOptions,
  type ThemeScopeResult,
} from './checks.js';
export {
  parseMediaCard,
  parseMetaTags,
  type MediaCardResult,
  type MediaCardValues,
} from './media-card.js';
export {
  evaluateOverflow,
  type OverflowMeasurement,
  type OverflowResult,
} from './overflow.js';
export {
  filterPageErrors,
  isIgnoredError,
  type PageErrorPattern,
} from './errors.js';
