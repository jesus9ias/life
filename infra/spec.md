# Game of Life — Infra Spec

## 1. Objective

Provision the static hosting **infrastructure** for the Game of Life frontend: an S3 bucket behind a CloudFront distribution, reachable through a custom subdomain over HTTPS. No backend, no API, no database.

This subproject creates and owns **empty infrastructure**. It does not build, upload, or publish any content. Filling the bucket is the job of a GitHub Actions workflow (section 7) that runs on a different trigger and a different cadence from `cdk deploy`.

## 2. Scope

### Included
- S3 bucket for static hosting (private, accessed only through CloudFront)
- CloudFront distribution with Origin Access Control (OAC) to the bucket
- ACM certificate for the custom subdomain (imported, not created — see section 4)
- Route53 alias record pointing the subdomain to the CloudFront distribution
- Cache-behaviour configuration on the distribution (which paths are cached long-term and which are not)
- Stack outputs exposing the identifiers needed to configure the publishing workflow (section 7)

### Explicitly out of scope
- **Uploading site content.** No `BucketDeployment` construct, no asset bundling, no `cdk deploy` step that touches the bucket's contents. The bucket is created empty and stays empty as far as this subproject is concerned
- **Running cache invalidations.** The distribution is *configured* here; invalidating it after a content change is the publishing workflow's responsibility
- **The publishing workflow itself.** The GitHub Actions workflow that builds and uploads the site is not defined in this subproject — it lives at the repository root (`.github/workflows/`) and is built as a separate stage after both subprojects are complete
- **Any IAM identity for publishing.** No user, no role, no OIDC provider. The credentials the workflow uses are created by hand, outside this stack (section 5.1)
- Any compute resource (Lambda, API Gateway, containers) — this project has no backend
- Any database or persistence layer — consistent with the main spec, board state is client-side and ephemeral
- Multi-environment setup (staging/prod) — single environment for this version, parameterized enough that adding environments later doesn't require rework

## 3. Environment configuration

Nothing environment-specific is hardcoded in the CDK code. All of the following are read from `.env`:

| Variable | Description |
|---|---|
| `DOMAIN_NAME` | Root domain already managed in Route53 (e.g. `example.com`) |
| `SUBDOMAIN` | Subdomain to create for this project (e.g. `life`) |
| `HOSTED_ZONE_ID` | Route53 hosted zone ID for `DOMAIN_NAME` |
| `CERTIFICATE_ARN` | ARN of an existing ACM certificate covering `{SUBDOMAIN}.{DOMAIN_NAME}` (reused, not created by this project — consistent with other projects' pattern) |
| `AWS_ACCOUNT_ID` | Target AWS account |
| `AWS_REGION` | Target region for the stack (S3 bucket) |

**Nothing about GitHub or about publishing credentials appears here** — this stack creates no IAM identity (section 5.1). No variable points at a build output directory or any filesystem path outside this subproject either, because nothing here reads site content.

One optional variable exists, and it is deliberately not part of the table above:

| Variable | Description |
|---|---|
| `AWS_PROFILE` | Which profile from `~/.aws/credentials` the CDK CLI authenticates with. Optional; omit it to use the default credential chain |

It is listed separately because **the config module never reads it**. It is the AWS SDK's own variable: the npm scripts load `.env`, the CDK CLI inherits the environment, and the SDK resolves credentials from it. Nothing about the synthesized template changes because of it, which is why it is neither required nor validated — and why nobody should later "finish wiring it up" into `InfraConfig` on the assumption that it was forgotten.

Two consequences worth knowing: setting it to an *empty* value is not the same as omitting it, since the SDK will look for a profile literally named `""`; and it has no bearing on CI, where the publishing workflow authenticates with access keys rather than a local profile.

The full public URL is composed as `https://{SUBDOMAIN}.{DOMAIN_NAME}`, never written literally in code.

**`.env` loading is wired into the npm scripts**, not left to the operator's shell. Every script that synthesizes or deploys (`synth`, `diff`, `deploy`, `destroy`) loads `.env` before invoking the CDK CLI, so there is no way to run the stack against a partially-configured environment by forgetting to source a file. A single config module is the only place that reads `process.env`; the stack code receives a typed, already-validated config object and never touches `process.env` itself.

**Validation is fail-fast.** A missing or empty required variable aborts before any CDK construct is instantiated, with an error naming the specific variable. This is the behaviour Stage 1 tests directly.

`cdk deploy` here is an occasional operation — run when the infrastructure's shape changes, not when the site's content changes. Content deploys never invoke the CDK CLI.

`.env` is never committed; `.env.example` documents every variable above with placeholder values.

## 4. Stack structure

The certificate is **reused, not created** by this project (see `CERTIFICATE_ARN` in section 3), imported via `Certificate.fromCertificateArn`. Because it's a reference by ARN rather than a resource being created, CDK has no us-east-1 constraint to work around here — the certificate is expected to already live in us-east-1 (a CloudFront requirement independent of this stack), but this project doesn't need a dedicated stack to enforce that, since it isn't creating anything there. This means a single stack is sufficient:

**`LifeHostingStack`** (deployed in `AWS_REGION`)
- S3 bucket (private, block all public access, versioning off — content is a reproducible build artifact, encrypted at rest, non-TLS requests denied)
  - **Removal policy: retain.** The usual convenience for a disposable bucket is `autoDeleteObjects`, but that construct ships a Lambda-backed custom resource, and section 2 puts compute resources out of scope. The consequence is deliberate and worth knowing: `cdk destroy` leaves the bucket behind, and emptying and deleting it is a manual step
- CloudFront distribution with Origin Access Control to the bucket
- Custom domain configuration on the distribution, referencing the imported certificate (`CERTIFICATE_ARN`)
- Route53 alias A/AAAA record for `{SUBDOMAIN}.{DOMAIN_NAME}` pointing to the CloudFront distribution
- Stack outputs (`CfnOutput`) publishing the bucket name, the distribution id, and the resulting site URL — the handoff surface described in section 7

The `Life` prefix on the stack name is deliberate, to avoid collisions with stacks from other projects in the same AWS account/region (e.g. Arcade's per-game stacks, Elements' deployment stack).

## 5. Security and access

- The S3 bucket has no public access of any kind; it's only reachable by CloudFront through Origin Access Control (OAC), not the older Origin Access Identity (OAI)
- CloudFront enforces HTTPS (redirect HTTP to HTTPS), TLS via the ACM certificate imported through `CERTIFICATE_ARN`
- **Minimum TLS version `TLSv1.2_2021`.** CloudFront's default security policy still admits TLS 1.0/1.1 clients; there is no such client worth serving a 2026 static site to, so the floor is raised explicitly
- **SNI, not a dedicated IP.** Dedicated-IP SSL bills hourly per distribution and exists for clients that predate SNI. Nothing in this project's audience needs it
- No secrets are needed at runtime — the frontend build is fully static with no API keys or credentials embedded in it (the app has no backend calls at all, per the main spec)

### 5.1 Publishing credentials

**This stack creates no IAM identity** — no user, no role, no OIDC provider. The publishing workflow authenticates with an IAM user and access keys **created by hand, outside CDK**, held as repository secrets. This is the same pattern as the other projects in this AWS account.

The user is created with exactly the permissions publishing needs, and nothing else:

| Permission | Resource |
|---|---|
| `s3:PutObject`, `s3:DeleteObject` | This project's bucket contents |
| `s3:ListBucket` | This project's bucket |
| `cloudfront:CreateInvalidation` | This project's distribution |

No wildcard resources, no console access, and the keys are rotated on a schedule. Access keys do not expire on their own, so scoping them tightly is what limits the blast radius if one leaks.

> **OIDC federation is a candidate for a later iteration.** It avoids long-lived credentials entirely, and adopting it is a contained change: a provider and a role in this stack, and a different credentials step in the workflow. Nothing else depends on the choice.

## 6. Caching behaviour

Cache *policy* is infrastructure and is defined here. Cache *invalidation* is a publishing action and is not.

**Caching is origin-controlled.** The distribution defines one cache policy whose bounds let each object's own `Cache-Control` header decide its lifetime:

| Bound | Value | Why |
|---|---|---|
| Min TTL | 0 | Nothing is forced to be cached |
| Default TTL | 0 | An object arriving with no `Cache-Control` is revalidated every request |
| Max TTL | 1 year | The ceiling a fingerprinted asset may ask for |

This satisfies the two requirements — fingerprinted assets cached aggressively, entry points refreshed promptly — **without the distribution knowing any path conventions**. The obvious alternative, path-pattern cache behaviours such as `*.html` or `/_astro/*`, would encode the frontend's build layout into this subproject and break the boundary in section 7. There is therefore exactly one cache behaviour, and adding a second is a boundary violation unless it can be expressed without naming a frontend output path.

A default TTL of zero is deliberate rather than conservative: it makes the failure mode of a forgotten header "slower than necessary" instead of "the site is stale and nobody knows why".

**This places a requirement on the publisher** (section 7): objects must be uploaded with appropriate `Cache-Control` headers, since the distribution no longer infers lifetimes on its own.

The cache key is the path alone — no headers, cookies or query strings. A static site with no backend has nothing to vary on, and including any of them would fragment the cache for no benefit.

The distribution is configured so the publishing workflow can make a change visible with a single `/*` invalidation. Given the project's low publish frequency and small asset footprint, a targeted per-path invalidation is not worth the complexity — but issuing it is the workflow's call, not this stack's.

## 7. Boundary with the publishing workflow

**This subproject creates infrastructure. A GitHub Actions workflow puts content into it.** These are two separate concerns with different triggers: the stack changes when the infrastructure's shape changes; the site's content changes on every merge.

Infra contains no path, import, or build reference into the frontend, and knows nothing about Astro, its output conventions, or even that the sibling project is called "frontend". It also contains no reference to the workflow.

### What this stack hands over

The stack exposes as CloudFormation outputs the identifiers a publisher needs:

| Output | Becomes the repository secret | Used for |
|---|---|---|
| Bucket name | `S3_BUCKET_NAME` | The upload target |
| Distribution id | `CLOUDFRONT_DISTRIBUTION_ID` | The invalidation target |
| Site URL (`https://{SUBDOMAIN}.{DOMAIN_NAME}`) | — | Reporting / post-deploy checks |

**The workflow reads repository secrets, not these outputs.** The outputs are how the *developer* finds the values to paste in after the first deploy, matching how the other projects in this account are wired. Querying CloudFormation at publish time would survive recreating a resource without touching anything, but it costs an extra AWS call and a CloudFormation read permission on every run — not worth it at this project's deploy frequency.

The consequence is worth knowing: **recreating the bucket or the distribution means updating the secret by hand.** Nothing warns you; publishing simply starts writing to a bucket that no longer serves the site.

### What the workflow does (not defined here)

Authenticates with IAM access keys from repository secrets (section 5.1), builds the site, syncs the result to the bucket, and issues a CloudFront invalidation. It lives at `.github/workflows/` in the repository root and is built as a separate stage once both subprojects are complete — it belongs to neither, being the only component that knows both sides.

**One obligation flows from this stack to the workflow.** Because caching is origin-controlled (section 6), the workflow must upload objects with appropriate `Cache-Control` headers:

| Object kind | Header |
|---|---|
| Fingerprinted assets (content-hashed filenames) | a long `max-age`, up to the one-year ceiling, `immutable` |
| HTML entry points and anything else non-fingerprinted | `no-cache`, or a short `max-age` |

Knowing which files fall in which bucket requires knowing the build's output layout — which the workflow knows and this stack deliberately does not. That is why the obligation sits on this side of the boundary rather than in the distribution's configuration.

### Consequences for this spec

- No `BucketDeployment` construct, and no dependency on `aws-cdk-lib/aws-s3-deployment`
- No relative path such as `../frontend/dist` anywhere in this subproject, including its tests
- No `.env` variable pointing at a build output, and none naming a repository or a branch
- No IAM user, role or OIDC provider in the synthesized template, asserted negatively in section 8
- Deploying the stack against an empty bucket is a **correct, expected state**, not an incomplete deployment. The end-to-end check in Stage 5 therefore verifies that the subdomain resolves and terminates TLS correctly; whether it serves a real page depends on the workflow having run, which is outside this subproject's control
- The stack must be deployable and re-deployable **before any site content exists**. Nothing in it may assume the bucket is non-empty

## 8. Testing strategy

Following the same TDD discipline as the rest of the project, adapted to infrastructure code:
- CDK unit tests using the CDK Assertions library (`aws-cdk-lib/assertions`), asserting on synthesized CloudFormation templates — not deployment-time tests
- Fine-grained resource assertions (bucket is private, distribution uses OAC, distribution references the imported certificate ARN, alias record targets the distribution, expected outputs are present) rather than full-template snapshot tests, so tests stay meaningful when unrelated resource properties change
- A negative assertion that the synthesized template contains **no bucket-deployment resources** — the boundary in section 7 is enforced by a test, not just by prose
- A negative assertion that the template contains **no IAM user, role or OIDC provider** — publishing credentials live outside this stack (section 5.1), and a test is what keeps that true
- Tests are written before the corresponding stack code, per stage, same TDD-first discipline as elsewhere in this project
- **Tests never read a real `.env`.** Environment values are injected into the process under test or supplied as fixtures, so the suite passes identically on a machine with no `.env` file — including CI. A test that only passes because the developer's local `.env` happens to be populated is not a test

**Known blind spot: `cdk.json` is not covered.** The suite builds its own `new App()`, which does not load `cdk.json`, so nothing in the `context` block is ever exercised. A feature flag that CDK v2 has removed makes `cdk synth` throw while all tests stay green, and a flag name that never existed is accepted silently and does nothing. Both happened. Flags added here must be checked against `node_modules/aws-cdk-lib/cx-api/FEATURE_FLAGS.md`, which is the reference for the installed version — writing them from memory is how the two above got in.

## 9. Implementation stages (stage-gated)

Each stage requires explicit authorization before moving to the next, per the project's standard discipline.

1. **Scaffolding**: CDK v2 app structure, `.env` loading wired into the npm scripts (section 3), `.env.example`, `CLAUDE.md` for this subproject, no resources yet — just the app entrypoint and the config module, with tests written first asserting that config values are read correctly and that every required variable (including `CERTIFICATE_ARN`) is validated fail-fast when missing or empty
2. **`LifeHostingStack` — bucket and distribution**: private S3 bucket, CloudFront distribution with OAC, no custom domain yet (default CloudFront domain), with assertions
3. **`LifeHostingStack` — custom domain**: import the certificate via `CERTIFICATE_ARN`, wire it into the distribution, add the Route53 alias record, with assertions
4. **Cache behaviour and handoff outputs**: the cache policy of section 6, and the `CfnOutput`s of section 7 (bucket name, distribution id, site URL), with assertions — including the negative assertion that no bucket-deployment resource exists
5. **End-to-end validation**: deploy against an empty bucket, confirming the subdomain resolves, HTTPS terminates with the imported certificate, and the outputs report the expected identifiers. See section 9.1

**Who runs what.** Every AWS-touching command in these stages — `cdk bootstrap`, `synth`, `diff`, `deploy`, `destroy`, and anything under the `aws` CLI — is run by the developer, never by the assistant (root `CLAUDE.md`, "Hard limits"). Each stage is prepared to the point of being runnable, with the exact command stated, and handed over. CDK Assertions tests are exempt: they synthesize in memory and never contact AWS.

### 9.1 Stage 5 validation checklist

This stage consists entirely of commands the developer runs. Everything before it is verified by synthesis in memory; this is the only point where the design meets a real account.

**Preconditions** — each of these fails at deploy time rather than synth time, so they are worth confirming first:

| Precondition | How it fails if wrong |
|---|---|
| `.env` exists, filled from `.env.example` | `ConfigValidationError` listing the missing variables, before any construct is built |
| The ACM certificate lives in **us-east-1** | CloudFront rejects the distribution: `InvalidViewerCertificate`. This holds even when the stack deploys elsewhere — it is a CloudFront constraint, not a stack one |
| The certificate covers `{SUBDOMAIN}.{DOMAIN_NAME}` exactly, or by wildcard | Same error, same message — the two causes are indistinguishable from the output |
| `HOSTED_ZONE_ID` is the zone actually authoritative for `DOMAIN_NAME` | Record creation fails, or succeeds in a zone nobody queries and the name never resolves |
| The account is CDK-bootstrapped in `AWS_REGION` | The deploy refuses, naming the missing bootstrap stack |

**Sequence:**

1. `npm test` and `npm run typecheck` — green before anything touches AWS
2. `npm run synth` — first execution of the real config path. Confirms `.env` parses and validation passes
3. `npm run diff` — review the resource list before creating anything
4. `npm run deploy`
5. Record the three outputs: `SiteBucketName`, `SiteDistributionId`, `SiteUrl`. The first two become the repository secrets `S3_BUCKET_NAME` and `CLOUDFRONT_DISTRIBUTION_ID` (section 7)

**Verification, against an empty bucket:**

| Check | Expected |
|---|---|
| `{SUBDOMAIN}.{DOMAIN_NAME}` resolves | An A and an AAAA record, both aliases to the distribution |
| HTTPS terminates | Certificate presented is the imported one, TLS 1.2 minimum |
| HTTP redirects to HTTPS | 301 |
| Requesting the site root | **403 or 404, and that is a pass** — the bucket is empty by design. A 200 would mean content arrived from somewhere this subproject does not control |
| Bucket is not publicly readable | Direct S3 URL denied; the site is reachable only through CloudFront |
| Outputs | Four, matching the deployed resources |

**Re-deploy idempotency:** running `npm run deploy` a second time with no code change should report no differences. The stack must be deployable and re-deployable before any site content exists.

**Not verifiable at this stage:** anything about publishing. No credentials, secrets or workflow exist yet, and this stack creates none of them. Confirming that publishing works belongs to the workflow's own stage.

## 10. Resolved cross-project questions

Both questions this spec originally left open for the frontend spec are now closed, and neither turned out to belong to infra:

- **Build output directory** — not infra's concern at all. This subproject never reads site content, so it needs no knowledge of any build's output layout. The publishing workflow is the only thing that maps a build directory to the bucket
- **Build-time environment variables for the frontend** — none. The frontend has no backend, no API calls, and no runtime need for the public URL, so nothing from this spec's variable set has to reach the frontend build
