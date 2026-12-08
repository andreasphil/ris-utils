---
type: operations
title: Build, CI and deployment
description: How code gets from a commit to production. Covers the GitHub Actions pipeline (backend, frontend and E2E jobs, then staging → smoke tests → UAT → prototype → production through ArgoCD), container images and signing, Trivy scans and CVE pins, Sonar quality gates, licence checks, Spring profiles per environment, and the API docs pipeline.
tags: [operations, ci, cd, github-actions, docker, trivy, sonar, argocd, deployment]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-08T12:57:25.389Z
sources:
  - id: openwiki-source-be639bdf576a7cfa2e9b93b2
    resource: repo://.github/workflows/backend.yml
  - id: openwiki-source-6766b7a0c14857435d2077c9
    resource: repo://.github/workflows/deploy.yml
  - id: openwiki-source-ca04911f6e4b45f5834a6f2e
    resource: repo://.github/workflows/e2e.yml
  - id: openwiki-source-a7a6c4c56fe0c75f23728339
    resource: repo://.github/workflows/pipeline.yml
  - id: openwiki-source-078f97403ed9a03d08a21fa8
    resource: repo://.github/workflows/scan-attest-sign-image.yml
  - id: openwiki-source-8a259d34354e6fa6cdeb3311
    resource: repo://.github/workflows/xsd-documentation.yml
  - id: openwiki-source-3faa2b7bad407fd5927e0131
    resource: repo://backend/build.gradle.kts
  - id: openwiki-source-600e7dce49b27b22f5486b40
    resource: repo://backend/Dockerfile
  - id: openwiki-source-d35a8b0ea86df95f1e623547
    resource: repo://backend/Dockerfile.prod
  - id: openwiki-source-ba2c7d98f9d061ad75a1f360
    resource: repo://backend/src/main/resources/application-production.yaml
  - id: openwiki-source-040a32c14b0ae8607cb792a7
    resource: repo://backend/src/main/resources/application-staging.yaml
generated: { by: "claude-code", at: "2026-12-08T12:57:25.389Z" }
---

# Build, CI and deployment

## Pipeline overview (`.github/workflows/pipeline.yml`)

The pipeline runs on pushes and pull requests to `main` (except changes that touch only `api-docs/**`), on a schedule (Mon and Wed 08:00 UTC), and manually. Pull-request runs cancel earlier runs for the same ref. Runs on `main` are never cancelled.

```mermaid
flowchart LR
  B[backend.yml] --> S[deploy staging]
  F[frontend.yml] --> S
  E[e2e.yml] --> S
  S --> ST[smoke-tests.yml]
  ST --> U[deploy uat]
  U --> P[deploy prototype]
  P --> PR[deploy production]
  B & F & E --> R[push-reports.yml, main only]
```

| Workflow | What it does |
| --- | --- |
| `backend.yml` | Gradle wrapper validation, `spotlessCheck`, `checkstyleMain/Test`, `checkLicense` (licence report artifact), `./gradlew sonar` (runs tests with JaCoCo) plus the SonarCloud quality gate, `integrationTest`, then image build/push and `scan-attest-sign-image.yml` |
| `frontend.yml` | `pnpm run prepare`, `style:check`, `coverage` (Vitest), SonarCloud and quality gate, `audit:licences`, Storybook build (artifact), Trivy file scan, on `main` creating the Sentry release with the `sentry` CLI (see [Observability and analytics](../integrations/observability-and-analytics.md#sentry)), image build/push (with `SENTRY_AUTH_TOKEN` for source maps) |
| `e2e.yml` | Builds nothing. Runs the backend (`./gradlew bootRun`, `SPRING_PROFILES_ACTIVE=e2e`) and the frontend dev server inside the Playwright container with an OpenSearch 2.11 service, then `playwright test --project <browser>` for **chromium, firefox and mobile** × **private features off/on** (`prototype`/`private`). Uploads reports, traces and backend logs |
| `deploy.yml` | `digitalservicebund/argocd-deploy` sets the image tag (commit SHA) for the app `ris-search-<env>` (production: `ris-search-production`). The actual manifests live in a separate GitOps repository |
| `smoke-tests.yml` | Playwright project `smoke-tests` against staging, with basic-auth secrets |
| `push-reports.yml` | Uploads test and scan reports to a reports bucket (only on `main`) |
| `api-docs-pipeline.yml` | Same idea for `api-docs/` (VitePress): style check, build, image, deploy. Triggered by `api-docs/**` changes and the same schedule |
| `xsd-documentation.yml` | `./gradlew xsdDocumentation`, which generates Markdown documentation of the XSD elements (the source of `doc/readme/glossary.md`) |
| `update-chainguard-image-version-cronjob.yml`, `clean-up-images.yml`, `manual-build-and-push-image.yml` | Base image digest bumps, registry cleanup, manual image publishing |

Every job reports failures to Slack (`notify-on-failure-gha`). Third-party actions are pinned to commit SHAs.

## Container images

| Image | Built from | Runtime |
| --- | --- | --- |
| `ghcr.io/digitalservicebund/ris-search:<sha>` (backend) | `backend/Dockerfile.prod`: Gradle JDK 25 builder → `ris-search-*.jar` | Chainguard JRE, `java -jar /app/app.jar` |
| `ghcr.io/digitalservicebund/ris-search/frontend:<sha>` | `frontend/Dockerfile`: Node builder → `.output/` | Chainguard Node, `dumb-init` + `start.sh` |
| `…/api-docs` | `api-docs/Dockerfile` | nginx |

`backend/Dockerfile` (no `.prod`) is a development image that runs `gradle bootRun`. It is not what gets deployed.

The backend build pulls `ris-html-transformation` and `ris-xml-schema` from GitHub Packages, with credentials from `GH_PACKAGES_REPOSITORY_USER`/`TOKEN` or the Gradle properties `global_gh_packages_user`/`token`. Builds without them fail with 401.

`scan-attest-sign-image.yml` scans each image with Trivy, using the app's `.trivyignore`, uploads SARIF as an artifact and, on `main`, to GitHub code scanning, then fails on findings. Images are signed with keyless cosign signatures (`doc/readme/container-image.md` explains how to verify them).

The same backend image runs both modes: the API server (default) and the import/sitemap/bulk CronJobs (`--task …`, see [S3-to-OpenSearch index sync](../backend/ingestion/index-sync-pipeline.md)).

## Vulnerabilities and dependency hygiene

- Trivy runs on the frontend files and on all images in CI, and locally (`doc/readme/vulnerability-scan.md`).
- Accepted findings go into `backend/.trivyignore`, `frontend/.trivyignore` or `api-docs/.trivyignore`. Fixes for transitive dependencies are pinned in Gradle (`gradle/libs.versions.toml`, dependency locking with `gradle.lockfile`) or as pnpm overrides. Remove pins once upstream has fixed the issue.
- Licence allow-lists: `allowed-licenses.json` (root, backend), `frontend/parse-allowed-licences.sh`, `api-docs/parse-allowed-licences.sh`.
- Git hooks via `lefthook.yml` (with `lefthook-local.yml` for local overrides).

## Environments and profiles

| Environment | Spring profile | ArgoCD app | Notes |
| --- | --- | --- | --- |
| local | `dev` (default), `e2e` | — | Local filesystem instead of S3, see [Local development](local-development.md) |
| staging | `staging` | `ris-search-staging` | Smoke tests run here |
| UAT | `uat` | `ris-search-uat` | |
| prototype | `prototype` | `ris-search-prototype` | N-Lex SOAP, feedback endpoint and PostHog backend client are enabled |
| production | `production` | `ris-search-production` | `/v1/**` needs an API key. Literature, administrative directive and Rechtsprechung controllers are not registered |

Each `application-<profile>.yaml` overrides environment-specific values such as the bucket `versionPrefix` (`V1/` in staging and production). Secrets (bucket credentials, OpenSearch credentials, API key hashes, basic auth) come from the platform's secret management, never from the repository. Profile differences in security, CORS and storage are covered in [API security and rate limiting](../backend/api/security-and-rate-limiting.md) and [Public REST API](../backend/api/rest-api.md#profile-gated-controllers).

## Code quality gates

- **Backend**: Spotless (Google Java Format), Checkstyle, JaCoCo coverage, SonarCloud project `digitalservicebund_ris-search-backend`. Config, e2e importer and some infrastructure classes are excluded from coverage.
- **Frontend**: oxlint and oxfmt (`pnpm lint`, `pnpm fmt`, `style:check`; frontend and api-docs use oxfmt's default print width (the former 80-column limit was removed)), Vitest coverage, SonarCloud, and type checking during `nuxt build`.
