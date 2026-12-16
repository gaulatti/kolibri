# Contributing to Kolibri

Thank you for looking at Kolibri. This file covers how to set up, check and
propose a change. The design rules that reviewers apply are in
[`.github/clouseau.md`](.github/clouseau.md) and [`AGENTS.md`](AGENTS.md).

## Before you start

- Read [`docs/architecture.md`](docs/architecture.md) for the trust boundaries and
  the owner-scoping rule that every read and write must respect.
- For a change to generation output, read
  [`docs/generation-pipeline.md`](docs/generation-pipeline.md) and the
  [Universal Figma compatibility prompt](docs/figma-compatibility-prompt.md).
- Open an issue first for a new capability, a new external publication target, or
  a change to what credentials the backend may read back. Those are product
  decisions, not ordinary fixes.

## Setting up

Kolibri needs Node.js 24 (see `.nvmrc`), npm and, for the full stack, Docker.

```bash
npm ci --prefix backend
npm ci --prefix frontend
npm ci --prefix infrastructure
```

To run the full local stack, follow [Local development](docs/operations.md#local-development).
It needs your own Cognito user pool; see [`docs/self-hosting.md`](docs/self-hosting.md).

## Checks

Run the checks that cover the packages you changed. Each one is also run in CI.

```bash
npm run build --prefix backend
npm test --prefix backend -- --runInBand     # unit tests
npm run typecheck --prefix frontend
npm test --prefix frontend
npm test --prefix infrastructure
npm run validate --prefix contract && npm test --prefix contract
```

Backend source coverage is measured with `npm run test:coverage --prefix backend`.
CI gates coverage in `changed_lines` mode against the base revision's measured
baseline; exact 100% line and branch coverage of `backend/src` applies only when
there is no base revision (a new branch or manual run).

### Test rules

- A **unit test** (`*.spec.ts`) mocks every external dependency: the database and
  ORM clients, Redis, HTTP and API clients, queues, the filesystem, network
  services and clocks where relevant. A unit test that opens a real connection
  is not a unit test.
- Tests that need a real database, cache, HTTP server or queue use an integration
  name that CI never runs: `*.db.spec.*`, `*.http.spec.*`, `*.int.spec.*`,
  `*.tenancy.spec.*`, or a file under `test/integration/`. Those tests stay in the
  repository, and you run them on your own machine when you change their area.
- Do not delete or disable a test to make a change pass. Fix the code or the
  assertion, and say why in the pull request.

## Configuration in commits

- Never commit a real AWS account ID, Cognito pool or client ID, domain prefix,
  host path, Figma token, npm token, database password or Secrets Manager ARN.
- Use the placeholders in the `.env.example` files. A committed example holds
  only placeholder values.
- The `VITE_*` variables are public. Anything secret goes in a server-side
  secret, not in them.

## Proposing a change

1. Branch from `main`. Keep each pull request to one purpose.
2. Make the change, add or update the tests it needs, and run the checks above.
3. Open a pull request against `main`. Describe the behavior change, the evidence
   you ran, and anything you could not verify.
4. Pull requests are reviewed under [`AGENTS.md`](AGENTS.md). A change to review
   controls, coverage measurement or the immutable contract release needs the
   owner's explicit confirmation.

Do not push to `main` directly. Do not merge your own pull request while its
review or CI gate is pending.

## Reporting security problems

Do not open a public issue for a vulnerability. Follow [`SECURITY.md`](SECURITY.md).

## Conduct

Participation is governed by the [Code of Conduct](CODE_OF_CONDUCT.md).
