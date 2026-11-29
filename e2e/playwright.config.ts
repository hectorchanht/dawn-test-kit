import { createConfig } from '@dawn-studio/test-kit';

// The self-test consumes the package by its own published name (Node
// self-reference through this package's `exports`, pointing at dist/) —
// the same import a consumer app writes. Build first: `npm run build`.
export default createConfig({
  testDir: './selftest',
  baseURL: 'http://127.0.0.1:4173',
  webServer: {
    command: 'node ./fixtures/server.mjs',
    port: 4173,
    reuseExistingServer: true,
  },
});
