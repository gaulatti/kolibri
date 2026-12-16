# Self-hosting Kolibri

This guide is for running your own Kolibri instance. Kolibri is a NestJS API, a
React Router single-page app and a PostgreSQL database. It generates component
packages from Figma files you own.

Every value below is a placeholder. Use your own identifiers and keep them out of
the repository.

## Requirements today

Three AWS services are **required** in this release. Kolibri does not yet have
pluggable storage or secrets drivers, so an installation without them does not
start in production mode.

| Service                    | Used for                                                                                                    | Required when                       |
| -------------------------- | ----------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| **Amazon Cognito**         | User sign-in. The backend verifies tokens against the user pool and app client; the frontend signs in through its hosted domain. | Always (local and production).      |
| **AWS Secrets Manager**    | The production settings entry (`SECRET_ARN`, `UNIQUE_KEY`) and the Design System runtime configuration secret. | Production mode.                    |
| **Amazon S3**              | Private storage for raw Figma snapshots, generated packages and downloadable ZIPs, plus presigned download URLs. | Production mode.                    |

Local development (`KOLIBRI_RUNTIME_MODE` unset with `NODE_ENV` not `production`)
stores secrets in a local SQLite file and artifacts on disk, so it needs no AWS
service other than Cognito for sign-in. Development still needs Cognito.

You also need:

- **PostgreSQL 17** (or a compatible version) reachable from the backend. TypeORM never
  synchronizes schemas; migrations run with `npm run migration:run:prod`. The
  `pgcrypto` extension must be installed by an administrator.
- **Node.js 24** and npm, to build the backend, frontend and infrastructure.
- **Docker** with Compose, for the local stack and the backend image.
- **Figma access tokens** for each Design System, entered through the application.
  They are write-only: the API never returns them.
- **Google OAuth client** if you use Google sign-in through Cognito.

## Architecture

```
Browser ──► Frontend (static, any HTTPS host)
   │             │ Cognito hosted sign-in
   ▼             ▼
Backend API ──► Cognito (token verification)
   │
   ├──► PostgreSQL       application records
   ├──► Secrets Manager  production settings entry, runtime secret
   └──► S3               raw snapshots, packages, ZIPs
```

The backend and the frontend are separate deployables. The frontend needs only
the public API origin and the Cognito values; the backend needs the production
settings entry and AWS access. See [`operations.md`](operations.md) for how the
project's own deployment is wired.

## Step by step

1. **Create the AWS resources.** Create a Cognito user pool with a public app
   client (no client secret), its hosted domain, and, if wanted, a Google identity
   provider. Create an S3 bucket for generation storage with public access
   blocked, and a Secrets Manager secret for the runtime configuration, initialized
   to `{}`.
2. **Create the database.** Create a dedicated database and role. Grant the role
   the rights migrations need, and install `pgcrypto` as an administrator.
3. **Write the production settings entry.** Store one JSON object in Secrets
   Manager under an opaque key of your choice. Its shape:

   ```json
   {
     "<UNIQUE_KEY>": {
       "postgresql": {
         "host": "<database-host>",
         "port": 5432,
         "database": "<database-name>",
         "username": "<database-user>",
         "password": "<database-password>",
         "ssl": true
       },
       "storage": { "driver": "s3", "bucket": "<generation-bucket-name>" },
       "npm": { "registry": "https://registry.npmjs.org" },
       "cognito": { "userPoolId": "<user-pool-id>", "appClientId": "<app-client-id>" },
       "cors": { "allowedOrigins": ["https://<frontend-host>"] }
     }
   }
   ```

   The backend copies `cognito` and `cors` into its process environment at start.
   A missing envelope, entry or required field stops the backend.
4. **Build and run the backend.** Build the image from `backend/` with the
   production target, give it `SECRET_ARN`, `UNIQUE_KEY`, `AWS_REGION` and
   `NODE_ENV=production`, and mount an AWS profile with read/write access to the
   secrets and the bucket prefix. Run the migrations in a short-lived container
   before starting the application.
5. **Build and host the frontend.** Set the three `VITE_*` values at build time,
   run `npm run build` in `frontend/`, and serve the static output over HTTPS. The
   Cognito app client's callback URL must be `<frontend-origin>/auth/callback`
   and its logout URL `<frontend-origin>/sign-in?signedOut=1`.
6. **Check it.** `GET <api>/health` returns `{"status":"ok"}`. Sign in through
   the frontend and confirm the callback returns to the same origin.

For the project's own CDK-based provisioning of steps 1 and 5, see
[`infrastructure/README.md`](../infrastructure/README.md). It is one way to do the
steps above, not a requirement.

## Environment variables

Only variables actually read by the code are listed. The backend's `.env.example`
and the frontend's `.env.example` are the committed defaults.

### Backend (`backend/`)

| Variable                      | Required                     | Default                    | Meaning |
| ----------------------------- | ---------------------------- | -------------------------- | ------- |
| `PORT`                        | No                           | `3000`                     | HTTP listen port. |
| `CORS_ALLOWED_ORIGINS`        | Yes, in every mode           | None                       | Comma-separated exact browser origins. The backend refuses to start without it. Local development gets it from `backend/.env.example`; production replaces it from the settings entry. |
| `NODE_ENV`                    | Set to `production` in production | —                    | Selects production providers when `KOLIBRI_RUNTIME_MODE` is unset. |
| `KOLIBRI_RUNTIME_MODE`        | No                           | Derived from `NODE_ENV`    | Explicit `local` or `production`. |
| `AWS_REGION`                  | Yes                          | —                          | Region of Cognito, S3 and Secrets Manager. Must match the user pool's region. |
| `COGNITO_USER_POOL_ID`        | Yes                          | —                          | Cognito user pool ID, `<region>_<id>`. Production replaces it from the settings entry. |
| `COGNITO_APP_CLIENT_ID`       | Yes                          | —                          | Public app-client ID used by the frontend. Production replaces it from the settings entry. |
| `SECRET_ARN`                  | Yes in production            | —                          | ARN or name of the Secrets Manager envelope holding the settings entry. |
| `UNIQUE_KEY`                  | Yes in production            | —                          | Opaque key of Kolibri's entry in that envelope. |
| `KOLIBRI_STACK_NAME`          | No                           | `kolibri`                  | Namespace for the runtime secret name (`<name>/runtime/design-systems`) and the S3 key prefix. Letters, digits and hyphens; starts with a letter. |
| `DATABASE_HOST`               | Local: yes. Production: from the entry | Compose PostgreSQL in local mode | PostgreSQL host. |
| `DATABASE_PORT`               | No                           | `5432`                     | PostgreSQL port, 1–65535. |
| `DATABASE_NAME`               | Local: yes                   | `kolibri` in Compose       | Database name. |
| `DATABASE_USER`               | Local: yes                   | `kolibri` in Compose       | Database role. |
| `DATABASE_PASSWORD`           | Local: yes                   | Compose development value  | Database password. Never commit a real one. |
| `DATABASE_SSL`                | No                           | `false`                    | `true` or `false`. |
| `DATABASE_SSL_REJECT_UNAUTHORIZED` | No                      | `true`                     | `true` or `false`; set `false` only for a private CA you have not configured. |
| `MCP_PUBLIC_URL`              | No                           | `http://localhost:3000`    | Public origin advertised by the MCP server. Trailing slashes are removed. |
| `MCP_OAUTH_REDIRECT_HOSTS`    | No                           | `localhost,127.0.0.1,claude.ai,claude.com` | Comma-separated hosts allowed as OAuth redirect targets for MCP clients. |
| `MCP_CONSENT_SECRET`          | Recommended                  | Random per process         | Secret that signs MCP consent state. Set it in production so consent survives restarts. |
| `KOLIBRI_PACKAGE_NAME`        | No                           | `@kolibri/design-system`   | Default npm package name for generated packages. Must derive to a safe directory name. |
| `KOLIBRI_PACKAGE_VERSION`     | No                           | `0.1.0`                    | Version used for generated packages. |
| `AWS_SHARED_CREDENTIALS_FILE` | No                           | SDK default (`~/.aws/credentials`) | Read by the AWS SDK, not by Kolibri. Points at the mounted credentials file in production. |

Production reads `postgresql`, `storage`, `npm`, `cognito` and `cors` from the
settings entry. `DATABASE_*` values in the table are derived from `postgresql`
there; you do not set them separately in production.

AWS credentials are never application variables. The SDK uses the standard
credential chain; in production, mount one credentials file read-only at
`/home/node/.aws/credentials` and set `AWS_SHARED_CREDENTIALS_FILE` to that path.
Do not mount the whole `~/.aws` directory.

### Frontend (`frontend/`, build-time)

All `VITE_*` values are public and are embedded in the static bundle.

| Variable                 | Required | Meaning |
| ------------------------ | -------- | ------- |
| `KOLIBRI_FRONTEND_URL`   | Dev server only | Origin the frontend is served from (`frontend/.env.example` uses `http://localhost:5173`). The Vite dev server fails without it; it derives `server.allowedHosts` from it. Not needed for a production build. |
| `VITE_API_BASE_URL`      | Yes      | Canonical API origin, without a route suffix. Must be HTTPS for an HTTPS frontend. |
| `VITE_COGNITO_DOMAIN`    | Yes      | Cognito hosted-domain origin, `https://<prefix>.auth.<region>.amazoncognito.com`. |
| `VITE_COGNITO_CLIENT_ID` | Yes      | Public app-client ID. The same value as the backend's `COGNITO_APP_CLIENT_ID`. |

### Infrastructure (`infrastructure/`, local CDK commands only)

| Variable                     | Required | Meaning |
| ---------------------------- | -------- | ------- |
| `KOLIBRI_DOMAIN`             | Yes      | Existing hosted-zone domain, for example `example.com`. |
| `KOLIBRI_HOSTED_ZONE_ID`     | Yes      | Route 53 hosted-zone ID. |
| `KOLIBRI_SUBDOMAIN`          | Yes      | Single DNS label that forms `<subdomain>.<domain>`. |
| `GOOGLE_OAUTH_CLIENT_ID`     | Yes      | Google web OAuth client ID for Cognito federation. |
| `GOOGLE_OAUTH_CLIENT_SECRET` | Yes      | Google web OAuth client secret, used only during CDK deployment. |
| `KOLIBRI_INCLUDE_LOCAL_DEV_CLIENT` | No | Set to `true` to also create a separate Cognito app client with localhost callback URLs. Default: not created. |

### Local stack (`compose.yaml`)

Compose reads `backend/.env.example` and `frontend/.env.example`, then overlays the
untracked `backend/.env` and `frontend/.env.local` when they exist. Its PostgreSQL
service takes `POSTGRES_DB`, `POSTGRES_USER` and `POSTGRES_PASSWORD`, which are
development values only.

### Deployment tooling (CI and Helix scripts)

These are read by the repository's workflows and scripts, not by the application:

| Name | Where | Meaning |
| ---- | ----- | ------- |
| `DEPLOYMENT_TOKEN`, `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY` | Backend deploy workflow (secrets) | Registry push and SSH access to the backend host. |
| `SECRET_ARN`, `UNIQUE_KEY` | Backend deploy workflow (secrets) | Passed to the container as the production settings reference. |
| `AWS_REGION` | Backend deploy workflow (variable) | Region passed to the container. |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | Frontend deploy workflow (secrets) | Frontend publisher credentials. |
| `AWS_REGION`, `FRONTEND_BUCKET_NAME`, `CLOUDFRONT_DISTRIBUTION_ID`, `VITE_API_BASE_URL`, `VITE_COGNITO_DOMAIN`, `VITE_COGNITO_CLIENT_ID` | Frontend deploy workflow (variables) | Target bucket, distribution, region and the public build values. |
| `AWS_SHARED_CREDENTIALS_FILE` | Backend deploy workflow | Set to `/home/node/.aws/credentials` in the container. |
| `DEEPSEEK_API_KEY`, `TYPESAFE_API_KEY` | CI review jobs (secrets) | Review provider keys. Not needed for verification. |
| `POSTGRES_UID`, `POSTGRES_GID` | `infrastructure/helix/provision-postgres.sh` (set by the script) | Peer-authentication IDs for the PostgreSQL administrator step. |

## Things this release does not do

- No pluggable storage or secrets drivers; S3 and Secrets Manager are required in
  production (see [Requirements today](#requirements-today)).
- Backups, retention and secret rotation are the operator's responsibility; see
  [`operations.md`](operations.md#backup-and-retention).
