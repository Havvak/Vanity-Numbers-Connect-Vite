import type { Plugin } from 'vite';
import { devCallers } from './src/fixtures/callers';

// Dev-only ('serve') mock for `GET /api/callers`. In production CloudFront forwards
// `/api/*` to the read Lambda from the same origin; `vite dev` serves nothing there,
// so without this the SPA's fetch always fails into the error state. This middleware
// answers that one path with canned JSON so the cards populate locally — no backend,
// no new deps, and no change to production code (api.ts / App.tsx are untouched).
//
// State toggle for design QA: append `?state=...` to the PAGE url, e.g.
//   http://localhost:5173/?state=error
//   ...&state=empty | loading | ready (default)
// The page url is read from the same-origin fetch's `referer` header (the request to
// `/api/callers` itself carries no query string).

type MockState = 'ready' | 'empty' | 'error' | 'loading';

function resolveState(url: string | undefined, referer: string | undefined): MockState {
  // Prefer an explicit query on the request itself, then fall back to the page url.
  for (const candidate of [url, referer]) {
    if (!candidate) continue;
    const match = /[?&]state=(ready|empty|error|loading)\b/.exec(candidate);
    if (match) return match[1] as MockState;
  }
  return 'ready';
}

export function mockApi(): Plugin {
  return {
    name: 'mock-api-callers',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api/callers', (req, res) => {
        const state = resolveState(req.url, req.headers.referer);

        // Keep the request pending so the loading skeletons stay on screen.
        if (state === 'loading') return;

        if (state === 'error') {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end('{}');
          return;
        }

        const body = state === 'empty' ? { callers: [] } : devCallers;
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(body));
      });
    },
  };
}
