---
type: guide
title: Local development
description: How to run the portal on a workstation. Covers OpenSearch with Docker Compose, the backend dev and e2e profiles and their filesystem-backed buckets (including the project-root naming requirement), the frontend dev server and .env, the nginx proxy to staging, GitHub Packages credentials, and lefthook Git hooks.
tags: [operations, local-development, docker, gradle, pnpm, profiles, setup]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-08T12:57:25.389Z
sources:
  - id: openwiki-source-60c2060eb5a72bb62d6355a2
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/repository/objectstorage/LocalFilesystemObjectStorageClient.java
  - id: openwiki-source-3ce4f1ee91f2aee301857544
    resource: repo://backend/src/main/resources/application-dev.yaml
  - id: openwiki-source-db2757287c6f4c4297cfb95a
    resource: repo://backend/src/main/resources/application-e2e.yaml
  - id: openwiki-source-ff58418d5e9f3eab053f1f75
    resource: repo://backend/src/main/resources/application.yaml
  - id: openwiki-source-b79fbbd921df689b4bbdc82f
    resource: repo://docker-compose.yml
  - id: openwiki-source-f085b773a83cd3d6493491cd
    resource: repo://frontend/staging-proxy/run.sh
  - id: openwiki-source-72b816a72bb5f72d95b334ea
    resource: repo://lefthook.yml
generated: { by: "claude-code", at: "2026-12-08T12:57:25.389Z" }
---

# Local development

## Prerequisites

Docker, a Java 25 JDK, Node.js and pnpm (versions in `frontend/package.json`), plus `jq` and `lefthook` if you make changes. After cloning, run `lefthook install` and copy `frontend/.env.example` to `frontend/.env`.

The backend build downloads `ris-html-transformation` and `ris-xml-schema` from GitHub Packages. Put a personal access token into the Gradle properties `global_gh_packages_user`/`global_gh_packages_token` (or the env vars `GH_PACKAGES_REPOSITORY_USER`/`TOKEN`), otherwise Gradle fails with 401 on `maven.pkg.github.com` (see `backend/README.md`).

## Start everything

```sh
# repository root: OpenSearch on :9200, OpenSearch Dashboards on :5601
docker compose up -d

# backend/: API on :8080, with E2E fixtures imported at startup
./gradlew bootRun --args='--spring.profiles.active=default,e2e'

# frontend/: Nuxt dev server on :3000
pnpm install && pnpm dev
```

Swagger UI is at <http://localhost:8080/swagger-ui/index.html>.

## Backend profiles locally

| Profile | Storage | Indices | Use |
| --- | --- | --- | --- |
| `dev` (Spring default when no profile is set) | Local filesystem at `backend/.local-storage/<bucket>/` | `norms`, `caselaws`, … | Your own data. Copy LDML files into the bucket folders and run a `--task import_…` |
| `e2e` | Local filesystem at `backend/e2e-data/<bucket>/` (checked-in fixtures) | `*_e2e` | E2E tests and demos. `EndToEndImporter` reindexes all kinds asynchronously once the app is ready |

In both, `ObsConfig` uses `LocalFilesystemObjectStorageClient` for every bucket (`norm`, `caselaw`, `literature`, `administrative-directive`, `portal`, `public-files`), and the SOAP N-Lex endpoint and permissive CORS are active. Security permits everything in `dev`/`e2e`/`test`. OpenSearch is reached at `${OPENSEARCH_HOST:localhost}:9200` without authentication.

**Gotcha: the checkout directory name matters.** `LocalFilesystemObjectStorageClient` resolves the storage path against the project root, which it finds by walking up from the working directory until it reaches a directory named **`ris-search`** or **`workspace`**. If you clone into a directory with any other name, it never finds one and the backend fails at startup.

Right after startup with `e2e`, searches can return incomplete results until the importer is done (watch for `Import E2E … data: done` in the log). To start over, delete the indices in OpenSearch (or recreate the container with `docker compose down && docker compose up -d`, since the compose file defines no data volume) and restart the backend. The schema is recreated at startup (see [OpenSearch indices and schema](../backend/search/opensearch-indices.md)).

Running a task locally works like in production:

```sh
./gradlew bootRun --args='--spring.profiles.active=dev --task import_caselaw'
```

## Frontend against staging

To work on the frontend with real data, you can point it at the staging API instead of a local backend:

1. Keep `NUXT_PUBLIC_RIS_BACKEND_URL=http://localhost:8080` in `frontend/.env`.
2. Run `frontend/staging-proxy/run.sh`. It starts an nginx container (image pinned by digest to 1.31.9) on `127.0.0.1:8080` that forwards to staging and adds the basic-auth header, which it reads from 1Password with `op`.

Don't run the local backend at the same time, because both need port 8080. E2E tests need the local backend with E2E data and fail against staging.

## Frontend environment

| Variable | Purpose |
| --- | --- |
| `NUXT_PUBLIC_RIS_BACKEND_URL` | API base URL (required) |
| `NUXT_PUBLIC_PRIVATE_FEATURES_ENABLED` | Turn on unreleased features. Set it to `true` for E2E runs |
| `NUXT_BASIC_AUTH` | Only needed when the API sits behind basic auth |
| `NUXT_PUBLIC_SENTRY_DSN`, `SENTRY_AUTH_TOKEN`, `SENTRY_RELEASE` | Sentry (normally unset locally) |

Keep secrets out of `.env` files committed to the repository. The staging proxy shows the intended pattern of fetching them from 1Password at runtime.

## Everyday commands

| Where | Command | What |
| --- | --- | --- |
| backend | `./gradlew test` / `integrationTest` | Unit / Testcontainers tests, see [Backend testing](../testing/backend-testing.md) |
| backend | `./gradlew spotlessApply` | Format |
| frontend | `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm fmt` | Vitest, types, oxlint, oxfmt |
| frontend | `pnpm exec playwright test --project chromium` | E2E, see [Frontend and E2E testing](../testing/frontend-testing.md) |
| frontend | `pnpm storybook` | Component playground on :6006 |
| frontend | `pnpm generate-api-types` | Regenerate API types from `src/public/openapi.json` |

## Git hooks (`lefthook.yml`)

- **pre-commit** (parallel): `spotlessApply` on staged backend files, `pnpm fmt` + `pnpm lint` on staged frontend and api-docs files (fixes are staged again), and Checkstyle Javadoc checks on staged backend files.
- **pre-push**: licence audits for backend (`checkLicense`) and frontend (`audit:licences`).
- `lefthook-local.yml` holds personal overrides.
