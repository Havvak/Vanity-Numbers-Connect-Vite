# CLAUDE.md

See @README.md for project overview and @package.json for npm commands.
See @docs\DECISIONS.md for the why/trade-offs.

## What this is

Amazon Connect vanity-number service. Caller dials in → contact flow invokes the **vanity Lambda**,
which converts the number into vanity numbers (`1-800-FLOWERS`), upserts the best 5 to DynamoDB, and
returns an SSML script for Polly to read the top 3. A **React SPA** shows the last 5 callers via a
read-only HTTP API. Deployed with **AWS CDK (TypeScript)**.

## Three npm packages — install/test separately

**Not** a workspace. Each has its own `package.json`, `node_modules`, and test runner. `web` depends on
the root package via a `file:..` link.

| Dir | Purpose | Test runner |
|---|---|---|
| root (`/`) | Lambda logic (`lambda/vanity`, `lambda/web`) | Jest + ts-jest |
| `infra/` | CDK app (stack + WebApp construct + assertions tests) | Jest + ts-jest |
| `web/` | React + Vite SPA | Vitest + React Testing Library |

```bash
npm install && npm test          # from each package's own dir
npx jest tests/scoring.test.ts   # single file/name (Jest: root or infra)
npm --prefix web test -- src/App.test.tsx   # single test (Vitest)
```

Node **20–22 LTS only** (`.nvmrc` + `engines`). Node 23+ crashes the CDK CLI / ts-node.

## Build & deploy IN ORDER (from repo root)

```bash
npm run synth
npm run diff
npm run deploy
```

`deploy`/`synth`/`diff` build `web/dist` **first** — CDK stages the SPA bundle (`BucketDeployment`) at
synth time, so a missing/stale `web/dist` fails synth or ships the wrong bundle. Run `npm --prefix web
install` once beforehand. Deploying also needs a one-time **manual** step (claim + bind a Connect phone
number in the console).

## Architecture notes that span files

- **Single stack, one construct.** Everything lives in `VanityStack` (`infra/lib/vanity-stack.ts`); web
  resources are in the `WebApp` construct (`infra/lib/web-app-construct.ts`), which receives the `table`
  object directly — no second stack, no cross-stack export.

- **DynamoDB shape.** PK `callerNumber` only (no sort key); one upserted item per caller. The `byRecency`
  GSI (constant `recordType` PK + `timestamp` SK) yields the last N distinct callers with one Query, no
  scan. Vanity Lambda has `grantWriteData` only; web read Lambda is granted exactly `dynamodb:Query` (not
  `grantReadData`) on the table + `/index/*`.

- **Connect response contract.** Connect lambda configured for string map and not JSON return, so the handler
  returns a **flat string map** (`vanity1..3`, `vanitySpeech`, `count`). The Lambda builds the *entire*
  spoken script (greeting + each option + goodbye) as SSML in one `vanitySpeech`; the flow only speaks
  `<speak>$.External.vanitySpeech</speak>`. Wording adapts to option count (0/1/2/3) — don't push wording
  logic into the flow JSON.

- **Lambda ARN in the flow JSON.** `contact-flow/vanity-flow.json` has the placeholder
  `__VANITY_LAMBDA_ARN__`, replaced with the CDK token at synth time in `vanity-stack.ts`. An infra test
  asserts no placeholder survives — keep the placeholder string in sync if you touch either side.

- **Wordlist is data, inlined at build.** `lambda/vanity/data/*.txt` (frequency-ranked, most-common-first)
  is bundled as a string via esbuild's `text` loader (in `vanity-stack.ts` bundling). Under Jest,
  `tests/txt-transform.js` mirrors this (registered in root `jest.config.js`). Line order = frequency rank,
  used only as a late tie-breaker.

- **Scoring** (`lambda/vanity/scoring.ts`): multi-word beam-search tiling, not brute force. Rank order:
  letters covered → fewer words → word commonality → later position → alphabetical. The Lambda never fails
  the call — DynamoDB writes are best-effort (logged + swallowed), a no-match number returns empty with a
  spoken apology.

- **Web app is single-origin.** One CloudFront distribution: default → private S3 (OAC), `/api/*` → HTTP
  API → read Lambda. SPA fetches `/api/callers` same-origin, so **no CORS** and no API-URL injection.
