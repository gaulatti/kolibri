# Operations

This document describes how Kolibri runs locally, how each deployable piece is
built and shipped, how CI verifies a change, and what to check when something
fails. Every value shown is a placeholder; real identifiers, hostnames and
credentials live only in the owner's environment, never in this repository.

For the command-level production runbook (one-time Helix setup, the production
PostgreSQL role, the shared Secrets Manager entry), see
[`infrastructure/README.md`](../infrastructure/README.md). To run Kolibri on your
own infrastructure, start with [`self-hosting.md`](self-hosting.md), which lists
every environment variable.

> **Generation preflight:** the saved Figma source must first pass the
> [Universal Figma compatibility prompt](figma-compatibility-prompt.md). A
> successful Figma-side audit does not replace checking the persisted backend
> Diagnostics tab after generation.

## What is deployed, and where

| Piece           | Built and shipped by                                | Runs on                                                                             |
| --------------- | --------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Backend API     | `.github/workflows/backend-deploy.yml`              | A Docker container on the on-premises Helix host, behind nginx on 127.0.0.1:3190.   |
| Backend image   | Same workflow, pushed to GitHub Container Registry  | `ghcr.io/<owner>/kolibri:<commit-sha>`.                                              |
| Frontend        | `.github/workflows/frontend-deploy.yml`            | Static files in a private S3 bucket behind CloudFront.                              |
| AWS resources   | `infrastructure/` (AWS CDK, run locally)            | Cognito, the S3 buckets, CloudFront and Route 53 records.                            |
| PostgreSQL      | Provisioned once on Helix by a script                | Helix's existing PostgreSQL server, reached from the container.                     |

The backend deploys through `workflow_run` after a green `Kolibri CI` push run
on `main`, for that run's `head_sha`. It has no manual trigger. The frontend
deploys the same way, and can also be started by hand with `workflow_dispatch`,
which deploys the current `main`. Merging to `main` therefore publishes both once
CI is green. Nothing else is deployed automatically.

## Toolchain

- Node.js 24 and npm (`.nvmrc` is the single source of the version);
- Docker with Compose Watch support, for local development;
- AWS CLI v2 and the CDK CLI (installed through `infrastructure/node_modules`),
  only when you run the infrastructure commands;
- PostgreSQL 17 for local development (Compose starts one).

The backend, frontend and infrastructure packages declare `engines.node`
(`>=24.0.0 <25`). `scripts/audit/policy.mjs` runs `npm audit` for each package
in CI and fails on a high or critical advisory that has no package-specific
exception in `scripts/audit/exceptions.json`. Each exception has an owner, a
rationale, evidence and a `reviewBy` date; an expired exception fails the check.

Optionally, `METRICS_TOKEN_FILE` names a file holding the bearer token for
`GET /metrics`. Unset, empty or unreadable fails closed with 503; a wrong or
absent bearer gets 401. The file is read on every scrape, so the token rotates
without a restart.

## Configuration ownership

Each component reads only its own configuration. Nothing is shared through a
root environment file.

| File                                 | Read by                                  | Contents                                                       |
| ------------------------------------ | ---------------------------------------- | -------------------------------------------------------------- |
| `backend/.env`                       | Backend process (local development)      | Port, CORS origins, Cognito identifiers, runtime mode.         |
| `frontend/.env.local`                | Vite at build time (public values only)  | API origin and Cognito hosted-domain values.                   |
| `infrastructure/.env`                | Local CDK commands only                  | Route 53 inputs and Google OAuth values for Cognito federation. |

Google OAuth values are CDK deployment inputs. They never belong in a runtime
environment or in the shared Secrets Manager entry. Infrastructure always
deploys to `us-east-1`, which CloudFront's certificate requires.

Production backend settings are not environment variables except for
`SECRET_ARN` and `UNIQUE_KEY`. Those two name Kolibri's entry in the shared
Secrets Manager envelope, which holds PostgreSQL, S3 storage, npm registry,
Cognito and CORS settings. A missing envelope, entry or required field stops
the backend at start; there is no fallback. The complete list is in
[`self-hosting.md`](self-hosting.md#environment-variables).

Frontend `VITE_*` values are public: Vite embeds them in the static bundle.
Never place AWS, Google, Figma or API credentials in them. Scopes are fixed to
`openid email profile`; callback and logout URLs come from
`window.location.origin`.

## Local development

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env.local
# Fill in the Cognito identifiers in both files with values from your user pool.
docker compose config
docker compose up --build --watch
```

`--watch` is required for source synchronization. Ordinary `docker compose up`
does not activate the `develop.watch` rules in `compose.yaml`.

| Service    | Compose upstream               | Canonical nginx URL              |
| ---------- | ------------------------------ | -------------------------------- |
| PostgreSQL | internal `postgres:5432`       | Not exposed through nginx.       |
| Frontend   | `http://localhost:5188`        | your frontend domain          |
| Backend    | `http://localhost:3188`        | your API domain           |
| Health     | `http://localhost:3188/health` | your API domain + `/health` |

Local nginx must proxy your frontend domain to `5188` and your API domain to
`3188`, preserve request headers, and use a trusted development certificate.
The `kolibri.dev` default was removed; Vite allows the host named by
`KOLIBRI_FRONTEND_URL`.

Local persistence uses Docker named volumes: `postgres-data` (application
records and migration state), `backend-data` (SQLite substitutes for the system
and Design System secrets) and `generation-artifacts` (raw snapshots, unpacked
packages and ZIPs). Volumes survive `docker compose down`. Deleting them is
destructive and is not part of a normal restart.

Local development still uses Cognito for sign-in. Secrets Manager and S3 are not
called in local mode.

Direct verification, without Compose:

```bash
(cd backend && npm ci && npm run build && npm test -- --runInBand)
(cd frontend && npm ci && npm run typecheck && npm run build)
(cd infrastructure && npm ci && npm run build && npm test -- --runInBand)
(cd contract && npm run validate && npm test)
docker compose config
```

## Backend deployment

`backend-deploy.yml` starts from `workflow_run` when the `Kolibri CI` workflow
completes on `main`. Every job is skipped unless that run concluded successfully
for a push, so only verified code deploys. It has no manual trigger, and it
builds and tags the image from the CI run's `head_sha`, never the branch head.
It has two jobs, both on the Helix runner:

1. **build:** build the image from `backend/` and push
   `ghcr.io/<owner>/kolibri:<commit-sha>` with the repository's
   `DEPLOYMENT_TOKEN`.
2. **deploy:** connect to Helix over SSH and run the pulled image's
   `npm run migration:run:prod` in a short-lived container. Only after the
   migration succeeds does it replace the `kolibri-backend` container on
   `127.0.0.1:3190`, with a restart policy, a health check and bounded Docker
   `local` logs (three 10 MiB files). Helix's nginx proxies the public API
   hostname to that port.

The deploy waits for the container's health check. A migration failure stops the
workflow before the running container is replaced. Rolling forward is the only
recovery path: fix the cause and push.

Repository secrets used by this workflow (names only): `DEPLOYMENT_TOKEN`,
`SECRET_ARN`, `UNIQUE_KEY`, `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`.
Repository variable: `AWS_REGION`.

The backend needs read access to the `SECRET_ARN` settings envelope (without it
production does not start), read and write access to the Secrets Manager secret
named `<stack>/runtime/design-systems`, and read/write/delete access to its S3
key prefix. AWS access keys are not application variables. Production mounts only
the Kolibri credentials file at `/home/node/.aws/credentials:ro`, not the
`~/.aws` directory.

## Frontend deployment

`frontend-deploy.yml` runs in the `production` environment on `ubuntu-latest`.
It starts from `workflow_run` after a green `Kolibri CI` push run on `main` and
checks out that run's `head_sha`; it can also be started by hand with
`workflow_dispatch`. Its steps:

1. check out, set up Node 24 and `npm ci` in `frontend/`;
2. build the static client;
3. `aws s3 sync --delete` to the private frontend bucket;
4. re-upload hashed `assets/` with immutable one-year caching;
5. invalidate `/*` on the CloudFront distribution.

The publisher's AWS keys are protected secrets in the `production` environment.
The workflow file lists the exact variable names it reads.

## Infrastructure

`npm run deploy` in `infrastructure/` runs the TypeScript build, CDK synth and
CDK deploy, then writes the default npm registry setting into the system secret
without overwriting existing values. It provisions:

- a Cognito user pool, a public app client without a client secret, its hosted
  domain, and a Google identity provider;
- a private, encrypted frontend bucket behind CloudFront with Origin Access
  Control, HTTP-to-HTTPS redirect, TLS 1.2 minimum and an ACM certificate in
  `us-east-1`;
- Route 53 A and AAAA aliases for the frontend subdomain;
- a private, encrypted generation bucket that blocks public access;
- retained secrets for the Design System runtime configuration;
- an encrypted ECR repository, retained from the earlier deployment path.

Google must authorize Cognito's response URL, not the frontend callback:
`https://<cognito-domain>.auth.<region>.amazoncognito.com/oauth2/idpresponse`.
The Cognito app client then redirects the browser to the frontend callback at
`<frontend-origin>/auth/callback`; logout returns to `/sign-in?signedOut=1`.

CDK marks persistent buckets, the user pool and secrets for retention. The
database and the backend host are not created by CDK.

## Continuous integration

`.github/workflows/ci.yml` runs on pull requests, on pushes to `main`, and on
manual dispatch. Its verification jobs need **no repository secret**:

- `resolve-clouseau` and `verify` check out and verify the pinned review engine,
  run the approval-policy and workflow-routing tests, run the dependency audit,
  build the backend, type-check the frontend, test the frontend
  (`npm run test --prefix frontend`), test the infrastructure and the neutral
  contract, and run the backend tests with source coverage;
- the coverage gate runs in `changed_lines` mode (`.github/clouseau.json`). CI
  measures the base revision's coverage as a baseline and compares the change
  against it. The stricter exact 100% line and branch gate over `backend/src`
  applies only when there is no base revision (a new branch or a manual run).

The review jobs (`assess-intent`, `approve-and-merge`, `apply-repair`,
`finalize-merge`) need `DEEPSEEK_API_KEY`, `TYPESAFE_API_KEY` and
`DEPLOYMENT_TOKEN`. A pull request that carries a signed local review record
uses the verifier without provider keys. Without the keys, an unreviewed pull
request fails the required approval check. That is deliberate: a skipped
assessment never counts as approval.

Run the same verification locally, without secrets:

```sh
npm ci --prefix backend && npm run build --prefix backend
npm run test:coverage --prefix backend   # writes backend/coverage/coverage-final.json
```

Artifact storage: `resolve-clouseau` and the review jobs do not upload or
download Actions artifacts, because the account's artifact quota is exhausted.
The review record moves between jobs as a job output. Every job runs on
`ubuntu-latest`, except the backend deploy workflow's build and deploy jobs,
which run on the Helix runner. The frontend deploy runs on `ubuntu-latest`.

## Production smoke test

After the backend and frontend deployments:

1. `GET <api>/health` returns `{"status":"ok"}`.
2. Open the frontend origin over HTTPS and sign in; the callback returns to the
   same origin.
3. Create a Design System, set its readable runtime configuration, and set the
   Figma token. The npm token is optional and set separately.
4. Start generation and watch the persisted events; refresh during the run and
   confirm status and events recover.
5. Inspect components, tokens, artifacts, warnings, errors and diagnostics.
6. Download the versioned ZIP and build its package and Storybook.
7. If publication is enabled, verify the assigned version on npm and the
   Design System's last published version.
8. Confirm raw snapshots are private and no credential appears in frontend
   output, API responses, package files, logs, S3 metadata or object keys.

## Backup and retention

Operators are responsible for:

- PostgreSQL backups and restore tests;
- Secrets Manager version retention;
- S3 lifecycle policy for private source snapshots;
- ECR image lifecycle policy;
- disk monitoring for the bounded Docker log store on Helix;
- rotation of the publisher keys, the backend's AWS profile, the deployment
  SSH key, the Google OAuth secret, the database password, and the Figma and
  npm tokens.

Deleting a Design System through the application deletes its run material and
history. Backups are the only recovery after the provider retention windows.

## Troubleshooting

### Sign-in returns to the sign-in page

- The frontend's Cognito client ID and the backend's must be the same value.
- The Cognito callback and logout URLs must exactly match the browser origin.
- Google must authorize Cognito's `/oauth2/idpresponse` URL.
- Do not configure localhost callback paths for a deployed frontend. The
  production app client takes only the frontend callback and logout URLs; the
  localhost URLs live in a separate `LocalDevAppClient` created only when the
  stack sets `includeLocalDevClient` (`KOLIBRI_INCLUDE_LOCAL_DEV_CLIENT=true`).
- Clear stale site data after changing the user pool or app client.

### Backend refuses to start with a Cognito error

- `COGNITO_USER_POOL_ID` must belong to `AWS_REGION` (the pool ID's prefix is
  the region). Both values come from the same user pool.
- In production, check the envelope entry's `cognito` fields; a missing field is
  reported by name and stops the start.

### CORS or mixed-content failure

- `VITE_API_BASE_URL` must be the HTTPS API origin when the page is HTTPS.
- Add the frontend origin to the backend's `CORS_ALLOWED_ORIGINS`. The backend
  has no default origin and refuses to start without one.
- Confirm nginx proxies both hosts to the correct non-colliding ports.

Confirm `KOLIBRI_FRONTEND_URL` names the served frontend origin; Vite
`server.allowedHosts` is derived from it. Restart the dev server after changing
it.

### Source edit has no effect in Docker

Compose was started without `--watch`. Restart with
`docker compose down && docker compose up --build --watch`.

### Runtime configuration unavailable

- Local: confirm the SQLite file in `backend-data` exists and is writable.
- Production: confirm `AWS_REGION` and `KOLIBRI_STACK_NAME`, run
  `aws sts get-caller-identity` with the mounted profile, and confirm the
  runtime secret is a JSON object (`{}` is valid when empty).

### Generation fails while loading Figma images

- The raw snapshot is stored before image retrieval.
- Image requests retry transient network errors, HTTP 429 and server errors.
- A failed run persists `FIGMA_IMAGE_RETRIEVAL_FAILED`, increments the error
  count, and keeps the metrics and diagnostics already calculated.
- Confirm the Figma token can read the file and the image endpoint from the
  backend host.

### Artifact exists in S3 but download fails

- The run must be `succeeded` and carry an `s3:` artifact reference.
- The backend identity needs access to the object prefix.
- The key must match `<stack>/runs/<run-id>/package/<name>-<version>.zip`.
- The presigned TTL must be 60–900 seconds.
- The frontend must treat the artifact API's JSON as a presigned redirect, not as
  ZIP bytes.

### npm publication fails after generation

This is a partial success; the download remains available.

- Inspect the persisted `publication_failed` event.
- Find the matching `npm_publication_failed` backend log by `runId`. Sensitive
  values appear only as `[REDACTED]`.
- Verify the npm token and its permission for the configured package scope, the
  registry setting, and that the assigned version is not already published.
- Build the downloaded package locally to separate generated-code failures from
  publication failures.

### AWS signature or access denied in CI

- Re-enter the access key ID and secret as separate protected secrets, without
  quotes or newlines.
- Validate the identity with an action the publisher is meant to perform, such
  as an ECR login or a bucket listing, not CloudFormation inspection.
- Ensure `AWS_REGION` matches the deployed resources.
