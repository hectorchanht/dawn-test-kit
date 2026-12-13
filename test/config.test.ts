import { describe, expect, it } from 'vitest';
import { createConfig } from '../src/config.js';

describe('createConfig', () => {
  it('produces the fleet projects: mobile-360 pinned at 360px + desktop', () => {
    const config = createConfig();
    const projects = config.projects ?? [];
    expect(projects.map((p) => p.name)).toEqual(['mobile-360', 'desktop']);
    expect(projects[0]?.use?.viewport).toEqual({ width: 360, height: 800 });
    expect(projects[1]?.use?.viewport?.width).toBe(1280);
  });

  it('defaults: retries off, trace on first retry, 30s timeout', () => {
    const config = createConfig();
    expect(config.retries).toBe(0);
    expect(config.timeout).toBe(30_000);
    expect(config.use?.trace).toBe('on-first-retry');
  });

  it('baseURL falls back to the BASE_URL env var and options win over env', () => {
    const previous = process.env.BASE_URL;
    process.env.BASE_URL = 'https://env.example';
    try {
      expect(createConfig().use?.baseURL).toBe('https://env.example');
      expect(createConfig({ baseURL: 'https://opt.example' }).use?.baseURL).toBe(
        'https://opt.example',
      );
    } finally {
      if (previous === undefined) delete process.env.BASE_URL;
      else process.env.BASE_URL = previous;
    }
  });

  it('passes webServer through untouched', () => {
    const webServer = { command: 'npm run serve', port: 4321 };
    expect(createConfig({ webServer }).webServer).toEqual(webServer);
  });
});

describe('createConfig options (config surface, conv-458)', () => {
  it('DEFAULT_CONFIG_OPTIONS is frozen all the way down', async () => {
    const { DEFAULT_CONFIG_OPTIONS: d } = await import('../src/config.js');
    expect(Object.isFrozen(d)).toBe(true);
    expect(Object.isFrozen(d.use)).toBe(true);
    expect(Object.isFrozen(d.mobileViewport)).toBe(true);
    expect(Object.isFrozen(d.desktopViewport)).toBe(true);
    expect(Object.isFrozen(d.reporter)).toBe(true);
  });

  it('defaults are read from DEFAULT_CONFIG_OPTIONS (no second copy)', async () => {
    const { DEFAULT_CONFIG_OPTIONS: d } = await import('../src/config.js');
    const config = createConfig();
    expect(config.expect?.timeout).toBe(d.expectTimeout);
    expect(config.expect?.timeout).toBe(5_000);
    expect(config.reporter).toEqual([['list']]);
    expect(config.use?.screenshot).toBe('only-on-failure');
    expect(config.projects?.[0]?.use?.viewport).toEqual(d.mobileViewport);
    expect(config.projects?.[1]?.use?.viewport).toEqual(d.desktopViewport);
    expect(config.projects?.[0]?.use?.userAgent).toContain('Pixel 7');
  });

  it('overrides: expectTimeout, reporter, viewports, devices, use passthrough', () => {
    const config = createConfig({
      expectTimeout: 9_000,
      reporter: [['dot']],
      mobileViewport: { width: 320, height: 640 },
      desktopViewport: { width: 1440, height: 900 },
      mobileDevice: 'iPhone 13',
      use: { locale: 'zh-HK', trace: 'off' },
    });
    expect(config.expect?.timeout).toBe(9_000);
    expect(config.reporter).toEqual([['dot']]);
    expect(config.projects?.[0]?.use?.viewport).toEqual({ width: 320, height: 640 });
    expect(config.projects?.[1]?.use?.viewport).toEqual({ width: 1440, height: 900 });
    expect(config.projects?.[0]?.use?.userAgent).toContain('iPhone');
    expect(config.use?.locale).toBe('zh-HK');
    expect(config.use?.trace).toBe('off');
    expect(config.use?.screenshot).toBe('only-on-failure');
  });

  it('projects replaces the fleet pair; unknown device throws loudly', () => {
    const config = createConfig({ projects: [{ name: 'only' }] });
    expect(config.projects?.map((p) => p.name)).toEqual(['only']);
    expect(() => createConfig({ mobileDevice: 'No Such Phone' })).toThrow(/unknown Playwright device/);
  });

  it('baseURL option beats use.baseURL', () => {
    expect(createConfig({ use: { baseURL: 'https://use.example' } }).use?.baseURL).toBe('https://use.example');
    expect(
      createConfig({ baseURL: 'https://opt.example', use: { baseURL: 'https://use.example' } }).use?.baseURL,
    ).toBe('https://opt.example');
  });
});
