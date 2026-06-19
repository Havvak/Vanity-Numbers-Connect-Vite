# Design Decisions & Write-up

This document covers the reasoning behind the implementation, the trade-offs and shortcuts taken, and what
I would change to make this production-ready at scale.

---

## 1. Why it's built this way

### Stack: AWS CDK + TypeScript end-to-end
One language across the Lambda, the tests, and the infrastructure keeps the cognitive load low and lets the
contact-flow JSON, Lambda ARN, and DynamoDB table name be wired together with type-checked references
instead of copy-paste. CDK was chosen over Terraform/SAM primarily for familiarity and because it lets the
infrastructure be unit-tested with `aws-cdk-lib/assertions` (see `infra/test`). The one cost: Amazon Connect
has **no curated L2 constructs** in CDK, so the Connect resources are L1 (`CfnInstance`, `CfnContactFlow`,
`CfnIntegrationAssociation`).

### "Best" = multi-word dictionary tiling instead of brute-force enumeration
A 7-digit number has up to 4^7 letter combinations. Generating them all and filtering is wasteful
and produces mostly garbage. The deeper problem is **coverage**: a random caller's number almost never
spells one whole word so a "match a whole dictionary word" approach finds little or nothing.

The approach is two-fold:
1. **A large, frequency-ranked dictionary**, inverted once at cold start into a `digit-code -> words` index.
   Matching is then a handful of map lookups per call instead of scanning every word, so the dictionary can
   be big and the call stays real-time.
2. **Multi-word tiling.** A beam-search DP walks the subscriber digits left to right; at each position it
   either keeps the literal digit or places any indexed word whose code matches the next run of digits. The
   result covers as much of the number as possible with one or several words (e.g. `1-800-CATS-BUY`).

Ranking (in `scoring.ts`): **letters covered -> fewer words -> word commonality -> later position ->
alphabetical**. "Letters covered" is the headline persisted score (the most intuitive measure of a catchy
number); "fewer words" keeps a single clean word (`FLOWERS`) ahead of a two-word cover of equal length;
"later position" prefers the word(s) toward the end with leftover digits up front (`1-800-444-CARS` reads
better than `1-800-CARS-444`).

### Readback: digits spoken, words pronounced
A vanity number like `1-512-TRYTENT` should be read "one, five-one-two, TRY, TENT". Not spelled
letter-by-letter and not mangled as one word. Only the Lambda knows which spans are placed words and which
are leftover digits, so per result it builds an **SSML fragment**: leftover digits use
`<say-as interpret-as="digits">` (spoken individually), each word is emitted as plain text (pronounced),
and `<break>` separates every segment, including the boundary *between* tiled words.

The Lambda then assembles these fragments into the **entire spoken script** (`buildReadback`). Greeting,
each numbered option, and goodbye, and returns it as a single `vanitySpeech` attribute. The contact flow
owns no wording: its prompt is just `<speak>$.External.vanitySpeech</speak>`. Keeping the whole script in
one place means the grammar can adapt to how many options were actually found. **0** ("Sorry, we could
not find any vanity numbers…"), **1** ("here is one vanity option"), or **2–3** ("here are N vanity
options. Option one… Option two…"), instead of the flow blindly reading three slots that may be empty.

### Dictionary as data, loaded at build time
The dictionary lives in a single plain-text file (`data/…-short-medium.txt`), ordered most-common-first,
and is inlined into the bundle at build time via esbuild's `text` loader (no runtime filesystem access; a
tiny Jest transformer mirrors this under test). Keeping the dictionary as data means it can be
swapped/expanded without touching code, and the file's line order doubles as the frequency rank used as a
tie-breaker (lower index = more common). Words as short as **2 letters** are eligible (`MIN_WORD_LEN = 2`).
Single letters are excluded as noise.

### Resilience: the phone call is the priority
The contact flow is a live, synchronous caller experience, so the Lambda is written to **never fail the
call**:
- DynamoDB writes are **best-effort**. A write failure is logged, and vanity numbers are
  still returned to the flow.
- If no word matches (e.g. a number that is all 0s and 1s), it returns a clean empty result
  (`count: "0"`) with a spoken apology in `vanitySpeech`. The caller is still recorded in DynamoDB.
- A withheld/blocked caller ID likewise returns the empty result and apology, so the call always says
  something graceful.
- The response is a **flat string map** (`vanity1..3`, `vanitySpeech`, `count`) for Connect compatability

### Data model — one upserted record per caller
`VanityTable`: PK `callerNumber` **only** (no sort key), on-demand billing (spiky call traffic, zero
capacity planning). Each call **upserts** the caller's single record with one `UpdateItem`: it overwrites 
`vanityNumbers` and `timestamp`, preserves `firstSeenAt` via `if_not_exists`, and atomically increments 
`callCount` (`ADD`). One write, zero reads, no read-modify-write race. The cheapest and fastest option, 
and it gives the web app free repeat-caller stats (first seen, last seen, total calls) for future use.

The `byRecency` GSI (constant `recordType` PK + `timestamp` SK) lets the bonus "last 5 callers" web app
query recent records without a full-table scan. With one item per caller, the GSI naturally yields the last
5 **distinct** callers (ordered by their latest call).

### Web app — static SPA + read API on the existing GSI
The web app is a single page showing the **last 5 callers**. The data model already supports it:
the read Lambda (`lambda/web/handler.ts`) runs **one** `Query` on the `byRecency` GSI (`recordType = 'CALL'`,
`ScanIndexForward: false`, `Limit: 5`). No scan, no application-side sorting. The frontend is **React + Vite +
TypeScript** (small, fast, ubiquitous; tested with Vitest + React Testing Library). It always renders **5
slots** with loading **skeletons**; fewer than 5 callers leaves friendly placeholder slots, and a fetch error
shows a Retry. Live/auto-updating results (polling / WebSocket / AppSync subscription) are deliberately **out
of scope**.

**Styling — MUI dark theme** The UI uses **Material UI** in a custom dark theme. To avoid
repeated cosmetic `sx` scattered across components, styles are split by *kind*: component **appearance**
(palette + a distinct non-default accent, corner radius, card elevation/hover, typography) is centralized in
`web/src/theme.ts` via `createTheme` (`palette`, `shape`, `components` `styleOverrides`/`defaultProps`), while
reusable **layout** `sx` (the responsive grid) lives in `web/src/styles.ts`; This keeps a single source of truth
for the look and the components nearly style-free.

**Local development without a backend.** In production CloudFront answers `/api/*`; under `vite dev` nothing
serves that path, so the SPA would only ever hit its error state. A **dev-only Vite plugin**
(`web/vite-mock-api.ts`, gated `apply: 'serve'`) intercepts `/api/callers` and returns canned fixtures
(`web/src/fixtures/callers.ts`, shared with the App tests), so `npm run dev` shows populated cards with no
deployed API, proxy, or new dependency. It's excluded from the production build and leaves `api.ts`/`App.tsx`
untouched (the same-origin relative-path contract is preserved — the dev server just answers it). A `?state=`
query param on the page URL (`empty`/`error`/`loading`/`ready`) lets every UI state be previewed for design QA.

**Hosting & topology.** A private **S3** bucket (no public access) holds the built SPA; **CloudFront** with
**Origin Access Control** is the only reader. One CloudFront distribution serves
everything: the default behavior fetches the SPA from S3, and an **`/api/*`** behavior forwards to the **HTTP
API** (`ALL_VIEWER_EXCEPT_HOST_HEADER` so API Gateway gets a valid Host; caching disabled for freshness).
Because the SPA and its API are one origin, the browser makes **same-origin** requests (`fetch('/api/callers')`)
— **no CORS** and no build-time API-URL injection.

**Security posture.** The table is never internet-reachable. The only public data path is
`CloudFront -> HTTP API -> read Lambda -> table`, and the Lambda's IAM grant is **read/`Query`-only** (via
`grantReadData`) running a single fixed last-5 query — no scan or arbitrary-key access is exposed. `/api/callers`
returns exactly what the page shows. It is, honestly, an **unauthenticated public endpoint** (it backs a public
SPA); hardening it (Cognito/auth, WAF/throttling, PII masking) is listed in #6.

**Single stack, factored construct.** All web resources live in the existing `VanityStack` via a reusable
`WebApp` **construct** (`infra/lib/web-app-construct.ts`), which receives the `table` object directly — no
second stack and no cross-stack export. Splitting the stateless web from the stateful/data stack (independent
deploy lifecycles) is a sound production convention but adds no value at this scale; it's noted as a future
step in #5. CDK stages the SPA bundle (`web/dist`) at **synth** time via `BucketDeployment`, so the root
`deploy`/`synth`/`diff` scripts build the web app first.

---

## 2. Struggles & problems overcome

- **Natural readback.** `say-as interpret-as="characters"` spelled *everything* (dashes included) and
  couldn't tell digits from words. Solved by having the Lambda emit a per-result SSML fragment (digits ->
  `interpret-as="digits"`, words pronounced) and assemble the full script itself, which the flow injects
  into its `<speak>` prompt — relying on Connect inserting the attribute's SSML un-escaped (it does, when
  the prompt is interpreted as SSML). Putting the whole script in the Lambda also lets the wording match
  the actual option count (0/1/2/3) rather than the flow reading fixed, possibly-empty slots.
- **Node toolchain version.** The CDK CLI and `ts-node` fail on bleeding-edge Node (a current/odd release
  crashed the app subprocess with `0xC0000005`). Pinned to Node 20–22 LTS via `.nvmrc` + `engines`.
- **Lambda ARN inside the flow definition.** The contact flow JSON must reference the deployed Lambda ARN,
  which doesn't exist until synth/deploy. Solved by templating a `__VANITY_LAMBDA_ARN__` placeholder and
  replacing it with the CDK token at synth time (resolves to a CloudFormation `Fn::Join`). An infra test
  asserts no placeholder survives.
- **CDK bundling across folders.** The Lambda lives at the repo root but the CDK app is in `infra/`. This
  required setting `projectRoot`/`depsLockFilePath` on `NodejsFunction` and making `esbuild` resolvable from
  the bundling working directory.
- **CDK Phone-number provisioning is unreliable** (see #4) cause for IaC boundary.

---

## 3. Shortcuts taken (would be bad practice in production)

| Shortcut | Why it's fine here | Production fix |
|---|---|---|
| **Word lists bundled into the artifact** | Self-contained, zero-latency lookups | Host the full frequency dictionary in S3 / a Lambda layer so it is updatable without a code deploy |
| **Manual phone-number claim/bind** | Keeps `cdk deploy` deterministic (see #4) | Automated claim behind a feature flag + custom resource, with quota pre-checks |
| **`RemovalPolicy.DESTROY` on the table** | Easy reviewer teardown | `RETAIN` + backups; never auto-delete customer data |
| **Single region, single stack** | Simplicity | Multi-region, split stacks |
| **`console.log` logging** | Enough to demo | Structured logging, correlation IDs, metrics |
| **Unauthenticated public web app / API** | Demo shows the last 5 callers per the requirement; data is read-only & `Query`-scoped | Auth (Cognito) or signed requests, WAF + throttling, PII masking of caller numbers |
| **Web app displays full caller numbers** | Take-home demo, not production; showing the full number makes the "last 5 callers" view legible | Mask/redact to last 4 digits in the API response and SPA (see #6) |

PII note: caller numbers are personal data. Even in the demo, logs **mask all but the last 4 digits**; the
stored number is the minimum needed to satisfy the requirement. Note the deliberate asymmetry: the vanity
Lambda masks numbers in its logs, but the web app (`GET /api/callers` -> read Lambda -> `CallerCard`) returns
and renders the **full** caller number. This is an intentional trade-off for a take-home assignment, not an
oversight. The full number makes the "last 5 callers" demo legible. In production it would be a PII concern,
so the API and SPA would mask/redact caller numbers (e.g. to the last 4 digits)

---

## 4. The phone-number decision (auto instance/flow, manual number)

The IaC automatically creates the Connect **instance, contact flow, Lambda, and association**. It
deliberately stops short of claiming and binding the **phone number**, which is left as a documented ~2-min
console step. Alternatives considered:

- **Fully automated `CfnPhoneNumber`:** most complete, but `cdk deploy` can fail
  outright when no DID is available in the region/country or when a new account lacks telephony quota and a
  released number is locked from re-claim for ~30 days (breaking repeated deploy/destroy).
- **Auto-claim number, manual bind:** still exposed to the DID-availability deploy failure.

This is a trade that loses some automation completeness but gains **deployment reliability**

---

## 5. What I'd do with more time

- **Web app hardening:** the bonus SPA is built (S3 + CloudFront/OAC, HTTP API, read Lambda on the `byRecency`
  GSI — see #1). Next: authenticate it (Cognito or a signed API), add WAF + throttling, mask PII, and add
  live/auto-updating results (currently deferred).
- **Split stacks:** separate the web (S3/CloudFront/API/read Lambda) from the Connect/data stack so each deploys
  on its own lifecycle (web changes ship without touching the call path). Single stack now for simplicity.
- **Better vanity numbers:** Purpose made large dictionary tailored specifically to the use case. Expand to 
  understand   the pronouncibilty of digits and how that effects vanity readback (eg: 4 as "for", 2 as "to/too")
- **Observability:** AWS Lambda Powertools (structured logs, metrics, tracing), CloudWatch alarms on errors
  and latency.
- **CI/CD:** GitHub Actions running `npm test` (both packages) + `cdk diff` on PRs, `cdk deploy` on merge.

---

## 6. Scaling, abuse, and hardening before high volume

**Throughput & cost**
- DynamoDB on-demand absorbs spikes but is less cost efficient than provisioned + autoscaling if volume becomes 
  predictiable and large.
- The `byRecency` GSI uses a **constant** partition key (`recordType = 'CALL'`), so every write lands in one
  physical partition. Fine at demo scale but a hot-partition / write-throttling risk at high volume. Shard
  the GSI key across N values (`CALL#0..CALL#9`, e.g. by hashing the caller number) and fan-in reads across
  the shards. Also narrow the GSI projection from `ProjectionType.ALL` to `ProjectionType.INCLUDE` with only
  `callerNumber`, `vanityNumbers`, `timestamp` to cut storage and write amplification.

**Security & abuse**
- **Telephony abuse:** rate-limit per caller, watch for traffic-pumping / toll fraud, and use Connect's
  contact-flow controls; alarm on abnormal call volume.
- **PII:** encrypt at rest (KMS CMK), add a DynamoDB **TTL** to expire records per a retention policy,
  redact logs (already masked), and document data handling for compliance (GDPR/CCPA).

**Quality gates**
- Expand test coverage (property-based tests for the T9/scoring logic), add contract tests for the Connect
  response shape, and snapshot-test the synthesized template.
