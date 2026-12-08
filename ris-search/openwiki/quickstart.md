---
type: guide
title: Quickstart
description: Entry point to the ris-search (NeuRIS portal) wiki. Says what the repository contains, how to run it locally in three commands, and which wiki page answers which kind of task.
tags: [quickstart, overview, navigation, onboarding]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-08T12:57:25.389Z
sources:
  - id: openwiki-source-3faa2b7bad407fd5927e0131
    resource: repo://backend/build.gradle.kts
  - id: openwiki-source-be8c685dad6210b8df6c87f6
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/Application.java
  - id: openwiki-source-1047363cf615000e4c9bb694
    resource: repo://frontend/package.json
  - id: openwiki-source-23775c3de52f3ab95a13cb8b
    resource: repo://README.md
generated: { by: "claude-code", at: "2026-12-08T12:57:25.389Z" }
---

# Quickstart

**ris-search** is the public portal of NeuRIS, the German federal legal information system (rechtsinformationen.bund.de). It serves search and reading for legislation, court decisions, legal literature and administrative directives. The mono-repo contains:

- `backend/`: Java 25 Spring Boot API (`/v1`), import jobs from S3 into OpenSearch, sitemaps, bulk exports, N-Lex SOAP
- `frontend/`: Nuxt (Vue, TypeScript, Tailwind) server-rendered portal
- `api-docs/`: VitePress site for the public API
- `doc/`: ADRs, C4 diagrams, operational readmes

Start with the [System overview](architecture/system-overview.md) for the big picture.

## Run it locally

```sh
docker compose up -d                                                    # repo root: OpenSearch :9200, Dashboards :5601
cd backend && ./gradlew bootRun --args='--spring.profiles.active=default,e2e'   # API :8080 with E2E fixtures
cd frontend && cp .env.example .env && pnpm install && pnpm dev          # portal :3000
```

You need a GitHub Packages token in Gradle for two private dependencies, and the checkout directory must be named `ris-search` (or `workspace`) for the local storage to resolve. Details and alternatives (such as the staging proxy) are in [Local development](operations/local-development.md).

## Where to look

| I want to… | Read |
| --- | --- |
| Understand the containers, stores and data flow | [System overview](architecture/system-overview.md) |
| Know what an ELI, expression, document number, ECLI, ULI/SLI is | [Document kinds and identifiers](concepts/document-kinds-and-identifiers.md) |
| Find out why a document is or isn't in the index, or fix an import | [S3-to-OpenSearch index sync](backend/ingestion/index-sync-pipeline.md) |
| Add or change a field taken from LDML XML | [LDML to OpenSearch mapping](backend/ingestion/ldml-mapping.md), then [OpenSearch indices and schema](backend/search/opensearch-indices.md) |
| Change analyzers, mappings, field aliases, or swap an index | [OpenSearch indices and schema](backend/search/opensearch-indices.md) |
| Tune ranking, filters or highlighting of the search box | [Simple search](backend/search/simple-search.md) |
| Work on Lucene query-string search or field codes like `AZ:` | [Advanced (Lucene) search](backend/search/advanced-search.md) |
| Add or change an API endpoint, response or error | [Public REST API](backend/api/rest-api.md) |
| Understand API keys, CORS, CSP, rate limits, environment access | [API security and rate limiting](backend/api/security-and-rate-limiting.md) |
| Work on sitemaps, bulk ZIPs, the ECLI crawler feed or N-Lex | [Sitemaps, bulk exports, ECLI crawler and N-Lex](backend/publishing/feeds-and-exports.md) |
| Understand the Nuxt app layout, data loading, config, feature flag | [Frontend application architecture](frontend/app-architecture.md) |
| Work on `/suche` or `/erweiterte-suche` | [Search UI](frontend/search-ui.md) |
| Work on a norm, decision, literature or directive page | [Document detail pages](frontend/document-pages.md) |
| Show, transform, extract or sanitize HTML from the backend | [Frontend HTML processing pipeline](frontend/html-processing.md) |
| Build or change a reusable component, typography or icons | [UI components and styling](frontend/ui-components.md) |
| Touch Sentry, PostHog, consent, feedback, metrics or alerts | [Observability and analytics](integrations/observability-and-analytics.md) |
| Write or run backend tests | [Backend testing](testing/backend-testing.md) |
| Write or run unit/E2E tests in the frontend | [Frontend and E2E testing](testing/frontend-testing.md) |
| Understand CI, images, deployments, Trivy/CVE handling | [Build, CI and deployment](operations/build-ci-and-deployment.md) |

## Things that surprise people

- **One backend binary, two modes.** Without arguments it serves the API. With `--task import_norms` and similar it runs a job and exits. Kubernetes CronJobs outside this repository schedule the jobs.
- **Import state lives in S3**, as status files in the portal bucket, not in OpenSearch as ADR 0015 says. The index can always be rebuilt from the buckets.
- **Production exposes less.** In the `production` profile `/v1/**` needs an API key, and the literature (`/v1/literaturnachweise`, `/v1/literature`), administrative directive and Rechtsprechung controllers are not registered.
- **The API is not versioned yet.** Until go-live, paths and fields are renamed to German and trimmed to what the portal needs in place (ADRs 0027–0029). `/v1` is only a prefix.
- **Field codes are index aliases.** `AZ:`, `TP:` and friends are defined in the OpenSearch templates, and they are part of the public query vocabulary.
- **Templates apply to new indices only.** A mapping change needs a new dated index and an alias switch.
- **Domain terms stay German** in code (ADR 0024), mixed with older English names.
- **The frontend fetches at page level** with top-level `await` and `createPageError` (a fatal `createError`, so the error page also shows after client-side navigation). The search pages are the documented exception.
- **Backend HTML is never rendered raw.** It goes through `processHtml`/`processSnippet` and `UiHtmlContent` (ADR 0030). Document HTML is not sanitized yet; each use case opts out explicitly until its allowlist exists.
- **The frontend uses no component library.** `components/ui/` is custom (reka-ui under two components) and must stay free of Nuxt so Storybook can render it.
