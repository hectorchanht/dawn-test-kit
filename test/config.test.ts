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
