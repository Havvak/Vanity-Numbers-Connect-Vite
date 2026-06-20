# Vanity Numbers Connect Vite

Convert an inbound caller's phone number into memorable **vanity numbers** (e.g. `1-800-FLOWERS`),
persist the best 5 to DynamoDB, and read the top 3 back to the caller through an **Amazon Connect**
contact flow. A small **React SPA** (the bonus deliverable) displays the last 5 callers and their vanity
numbers. Everything is deployed with **AWS CDK (TypeScript)**.

> Built as a small-but-production-shaped solution: typed code, unit + infrastructure tests, error
> handling, least-privilege IAM, and documented trade-offs. See [`docs/DECISIONS.md`](docs/DECISIONS.md)
> for the design rationale, shortcuts, and "what I'd do with more time / at scale".

---

## Architecture

![Architecture](./docs/ArchitectureDiagram.svg)

**Request path:** caller dials -> contact flow invokes the Lambda (caller number arrives automatically in
the Connect contact data) -> Lambda generates and scores vanity numbers, writes the best 5 to DynamoDB,
then assembles the **entire spoken script** for the top 3 (greeting, each option, goodbye) and returns it
as a single `vanitySpeech` attribute -> flow speaks only `<speak>$.External.vanitySpeech</speak>` via Amazon
Polly, **speaking leftover digits individually and pronouncing the words**.

---

## Repository layout

```
lambda/vanity/      Vanity Lambda source (pure logic + handler)
  ├─ t9.ts          keypad letter mapping + word encoding
  ├─ wordlist.ts    loads the combined word-list file (build-time)
  ├─ data/          frequency-ranked word list, most-common-first (.txt)
  ├─ scoring.ts     phone parsing + multi-word tiling + ranking + SSML readback
  └─ handler.ts     Connect event handling + DynamoDB persistence
lambda/web/         Read Lambda for the web app (Query byRecency GSI -> last 5)
web/                React + Vite SPA (last-5-callers page) + Vitest tests
tests/              Jest unit tests for the Lambdas
contact-flow/       Amazon Connect flow definition (JSON)
infra/              AWS CDK app (stack + WebApp construct + infra assertions tests)
docs/               design decisions & write-up
```

---

## How "best 5" is defined

Instead of brute-forcing ~4⁷ keypad combinations, we **tile the number with real words**: a large
frequency-ranked dictionary, beam-searched left to right, spells as much of the number as possible with
one *or several* words (e.g. `1-800-CATS-BUY`), leaving unmatched digits in place. Candidates rank by
letters covered -> fewer words -> word commonality -> later position -> alphabetical. If nothing matches
(e.g. a number of only 0s and 1s), the flow speaks a short apology, the call still completes gracefully
and the attempt is still recorded.

On readback, Polly speaks leftover **digits individually** and **pronounces the words** (`1-512-TRYTENT`
-> "one <break> five-one-two <break> TRY <break> TENT"). The Lambda builds the whole spoken script and 
returns it as one `vanitySpeech` attribute, with wording that adapts to how many options were found (0–3).

Full algorithm, ranking rationale, and SSML details in [`docs/DECISIONS.md`](docs/DECISIONS.md).

---

## Web app

A single-page **React + Vite + TypeScript** app (`web/`) shows the **last 5 callers** and their vanity
numbers, styled with **Material UI (MUI)** in a custom **dark theme**. The page renders 5 cards with
loading skeletons, a friendly placeholder for empty slots, and a Retry on fetch error.

Everything sits behind **one CloudFront distribution**: the default behavior serves the SPA from a private
**S3** bucket (OAC), and `/api/*` forwards to an **HTTP API -> read Lambda** that runs a single `Query`-only
last-5 lookup on the `byRecency` GSI. Same origin means **no CORS** and no API-URL injection, and the table
is never internet-reachable. Topology, styling split (`theme.ts`/`styles.ts`), security posture, and the
deliberately out-of-scope live updates are detailed in [`docs/DECISIONS.md`](docs/DECISIONS.md).

**Local development:**

```bash
cd web
npm install
npm run dev      # Vite dev server — a dev-only mock serves /api/callers, so the cards populate without a backend
npm test         # Vitest + React Testing Library
npm run build    # outputs web/dist (what CDK deploys)
```

A **dev-only Vite plugin** (`web/vite-mock-api.ts`, `apply: 'serve'`) answers `/api/callers` locally with
canned fixtures (`web/src/fixtures/callers.ts`), so `npm run dev` shows populated cards with no deployed API
or proxy. It's excluded from the production build and doesn't touch `api.ts`/`App.tsx`. Preview the other UI
states by appending a query param to the page URL — `?state=empty`, `?state=error`, `?state=loading`, or
`?state=ready` (default).

The CloudFront URL is printed as the `WebAppUrl` stack output after deploy.

---

## Prerequisites

- Node.js 20 or 22 LTS and npm (`nvm use` reads `.nvmrc`). Node 23+ is not yet
  supported by the CDK toolchain.
- An AWS account + credentials (`aws configure` / SSO) with permission to create Connect, Lambda,
  DynamoDB, IAM, and CloudWatch resources.
- AWS CDK bootstrapped in the target account/region once: `npx cdk bootstrap`
- Region with Amazon Connect availability (default: **us-east-1**)

## Install & test

```bash
# Lambda logic (vanity + web read handlers)
npm install
npm test

# Infrastructure
cd infra
npm install
npm test          # CDK assertions (synth uses a placeholder web/dist if not built)

# Web app
cd web
npm install
npm test          # Vitest + React Testing Library
```

## Deploy

```bash
# From the repo root. Builds web/dist, then synthesizes & deploys the single stack.
# instanceAlias must be globally unique + DNS-friendly.
npm run deploy -- -c instanceAlias=unique-alias

# Or step by step:
npm --prefix web run build  # produce web/dist (required by the deploy)
cd infra && npx cdk deploy -c instanceAlias=unique-alias
```

> The root `deploy`/`synth`/`diff` scripts build `web/dist` first because CDK stages the SPA bundle at synth
> time. Run `npm --prefix web install` once beforehand so the build has its dependencies.

CDK provisions a **single stack**: the DynamoDB table (+ GSI), the vanity Lambda, the Amazon Connect instance,
contact flow, and Lambda <-> instance association. **Plus** the web app (read Lambda, HTTP API, private S3 bucket,
and CloudFront distribution). Stack outputs include the instance ARN/alias, contact flow ARN, table name,
function name, and the web app's CloudFront URL (`WebAppUrl`), bucket, and API URL.

## One-time manual step: claim & bind a phone number

> **Why manual?** Claiming a DID via IaC can fail the whole deploy when no number is available in the
> chosen region/country or when a new account hasn't been granted telephony quota, and a released number
> is locked from re-claim for ~30 days which breaks repeatable `deploy`/`destroy`. Keeping this one ~2-minute
> console step out of the IaC makes `cdk deploy` deterministic.
> Rationale + alternatives in [`docs/DECISIONS.md`](docs/DECISIONS.md).

1. Amazon Connect console -> your instance -> **Channels -> Phone numbers -> Claim a number** (DID or toll-free).
2. Set the number's **Contact flow / IVR** to **`Vanity Numbers`**. Save.
3. Call the number. You'll hear three vanity options for your caller ID.

## Verify it worked

- Call the number and listen for the three options.
- Check DynamoDB: the `VanityTable` has a single item keyed by your caller number with `vanityNumbers`
  (best 5), `timestamp`, `firstSeenAt`, and `callCount`. Call again from the same number and the same item
  updates in place. `callCount` increments, `firstSeenAt` stays, no new item appears.

## Teardown

Release any claimed phone number from the Connect console first.

```bash
cd infra
npx cdk destroy
```

or from root

```bash
npm run destroy
```

---

## Notes & limitations

A deliberate, documented set of shortcuts (bundled word list, single region, manual number, unauthenticated
web app) is listed in [`docs/DECISIONS.md`](docs/DECISIONS.md) along with the production / high-volume /
security hardening I'd add next.
