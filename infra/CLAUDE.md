# Infra — Subproject Discipline

Rules specific to `infra/`. The root [`CLAUDE.md`](../CLAUDE.md) applies here too — in particular its **Hard limits** section, which forbids reading any real `.env` and forbids the assistant from running any CDK or AWS CLI command. Read [`spec.md`](spec.md) before touching anything in this folder.

## What this subproject is

An AWS CDK v2 app that provisions **empty static-hosting infrastructure**: an S3 bucket behind a CloudFront distribution, on a custom subdomain, plus the IAM trust a publishing workflow needs to fill it.

## What this subproject is NOT

This is the boundary that matters most here, because it is the one most easily eroded by a well-meaning change:

- **It does not upload site content.** No `BucketDeployment`, no `aws-cdk-lib/aws-s3-deployment` dependency, no asset bundling. The bucket is created empty and stays empty as far as this code is concerned
- **It does not invalidate the cache.** The distribution's cache *policy* is configured here; issuing an invalidation is the publishing workflow's job
- **It does not build anything**, and contains no reference to the frontend — no relative path, no import, no assumption about its output layout, not even in tests
- **It does not define the publishing workflow.** That lives at `.github/workflows/` in the repository root

A deploy that leaves the bucket empty is a **correct outcome**, not an incomplete one. If a future change makes that feel wrong, the change is wrong.

Section 8 of the spec requires a test asserting the synthesized template contains no bucket-deployment resources. Do not delete it — it is what keeps this boundary from being prose.

## Configuration

`src/config.ts` is the **only** module that reads environment variables. Stack code receives a validated `InfraConfig` and never touches `process.env`.

- `loadConfig(env)` takes the environment as an argument. This is not stylistic: it is what lets the suite run on a machine with no `.env` at all
- Validation is fail-fast and reports **every** problem in one error, not the first
- All variables are documented in [`.env.example`](.env.example), which is the only environment file that is read, written, or committed

### Never read `.env`

Per the root `CLAUDE.md`, the assistant does not open, print, grep, or otherwise inspect a real `.env`. When something looks misconfigured, describe what to check and hand it back to the developer — do not ask for its contents either.

### Tests never read `.env`

Environment values are injected per test. A test that passes only because the developer's local `.env` happens to be populated is not a test, and would be undiagnosable under the rule above. `vitest.config.ts` deliberately loads no dotenv setup file.

## Commands

The developer runs everything that touches AWS. The assistant runs only the first two.

```
npm test          # vitest — safe, synthesizes in memory, never contacts AWS
npm run typecheck # tsc --noEmit

npm run bootstrap # developer only
npm run synth     # developer only
npm run diff      # developer only
npm run deploy    # developer only
npm run destroy   # developer only
```

Every AWS-touching script loads `.env` itself via `dotenv-cli`, so there is no way to run against a partially-configured environment by forgetting to source a file. `npm test` deliberately does not.

## TDD

Tests are written **before** the stack code they assert on, per stage. Use CDK Assertions (`aws-cdk-lib/assertions`) with fine-grained resource assertions, not full-template snapshots — a snapshot test churns on unrelated CDK version bumps and stops being read.

Where a rule exists to constrain something (a policy scope, an absent construct), assert it **negatively** as well as positively. A test that only checks the intended permissions are present passes just as happily on a policy that also grants `s3:*`.

## Stage gating

Stages are defined in [`spec.md`](spec.md) §9. Each ends with a STOP and requires explicit authorization before the next begins. Current state is tracked there, not here.
