// Test-only preload (node --import): replaces global fetch with a canned
// URL → response table so scripts/consumers.mjs runs offline and
// deterministically. FAKE_FETCH = path to a JSON file:
//   { "routes": { "<exact url>": { "status": 200, "json": {...} | "text": "..." } } }
// Unknown URLs answer 404. Every call is appended (url + headers) as one JSON
// line to FAKE_FETCH_LOG when set, so tests can assert which endpoints and
// auth headers were used.
import { appendFileSync, readFileSync } from 'node:fs';

const { routes } = JSON.parse(readFileSync(process.env.FAKE_FETCH, 'utf8'));

globalThis.fetch = async (url, init = {}) => {
  const href = String(url);
  if (process.env.FAKE_FETCH_LOG) {
    appendFileSync(process.env.FAKE_FETCH_LOG, JSON.stringify({ url: href, headers: init.headers ?? {} }) + '\n');
  }
  const route = routes[href];
  if (!route) return new Response('not found', { status: 404 });
  const body = route.json !== undefined ? JSON.stringify(route.json) : (route.text ?? '');
  return new Response(body, { status: route.status ?? 200 });
};
