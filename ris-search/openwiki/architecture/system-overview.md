---
type: architecture
title: System overview
description: How the NeuRIS portal is put together. A Nuxt SSR frontend calls a Spring Boot API, which serves an OpenSearch index that is fed from S3 buckets written by upstream RIS systems.
tags: [architecture, overview, backend, frontend, opensearch, s3]
verified:
  - by: openwiki/0.9.0
    at: 2026-11-16T12:00:25.961Z
sources:
  - id: openwiki-source-be8c685dad6210b8df6c87f6
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/Application.java
  - id: openwiki-source-b13e071040d9cc56bf5c6f64
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/config/BulkExportConfig.java
  - id: openwiki-source-4d22ae0eb67f61d73ac62211
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/importer/ImportTaskProcessor.java
  - id: openwiki-source-abc3caa847f6df96e02360bd
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/service/BulkExportJob.java
  - id: openwiki-source-a710c9adf5365906a03f2014
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/service/IndexStatusService.java
  - id: openwiki-source-ff58418d5e9f3eab053f1f75
    resource: repo://backend/src/main/resources/application.yaml
  - id: openwiki-source-1047363cf615000e4c9bb694
    resource: repo://frontend/package.json
  - id: openwiki-source-0c3768b5e008f9c3a7ba48e6
    resource: repo://frontend/src/plugins/risBackend.ts
generated: { by: "claude-code", at: "2026-11-16T12:00:25.961Z" }
---

# System overview

This repository holds the public portal of NeuRIS (rechtsinformationen.bund.de): a search and reading portal for German federal legislation, court decisions, legal literature and administrative directives. It is a mono-repo with two deployable applications plus documentation:

| Part | Location | Stack | Role |
| --- | --- | --- | --- |
| Portal frontend | `frontend/` | Nuxt (Vue, TypeScript, Tailwind; own components, no component library), server-side rendered | Human-facing website: search, document pages, static content |
| Portal API | `backend/` | Java + Spring Boot, Gradle | Public `/v1` REST API, search, rendering, import jobs, sitemaps, bulk exports, N-Lex SOAP endpoint |
| API docs site | `api-docs/` | VitePress | Developer documentation for the public API |
| Docs and decisions | `doc/` | Markdown, Mermaid | ADRs, C4 diagrams, operational readmes |

## Containers and data flow

<!-- openwiki: mermaid parse failed and this diagram was converted to a text fence so it does not break rendering. Fix the diagram source and restore the mermaid fence. Parser error: Heuristic: an unescaped angle bracket inside a label breaks rendering; rephrase the label. -->
```text
flowchart LR
  subgraph upstream[Upstream RIS systems]
    caselaw[RIS Caselaw]
    norms[RIS Norms]
    other[Literature / directive sources]
  end
  subgraph s3[S3 object storage]
    buckets[(Per-kind buckets:<br/>XML + changelogs)]
    portal[(Portal bucket:<br/>status files, sitemaps,<br/>bulk exports)]
  end
  subgraph search[ris-search]
    api[Portal API<br/>Spring Boot]
    os[(OpenSearch)]
    fe[Portal frontend<br/>Nuxt SSR]
  end
  caselaw --> buckets
  norms --> buckets
  other --> buckets
  buckets -- "import jobs<br/>(--task …)" --> api
  api -- index --> os
  api -- read status --> portal
  fe -- "HTTPS/JSON" --> api
  api -- query --> os
  api -- "XML / attachments" --> buckets
  user((Users)) --> fe
  clients((API clients)) --> api
```

Upstream editorial systems (RIS Caselaw, RIS Norms and the others) never call the portal directly. They write LegalDocML XML files plus JSON changelog files into one S3 bucket per document kind. The portal API runs import jobs that read those changelogs and update OpenSearch. See [S3-to-OpenSearch index sync](../backend/ingestion/index-sync-pipeline.md).

The API answers search queries from OpenSearch. For full renditions (HTML, original XML, ZIP, attachments) it goes back to the S3 buckets and transforms the XML on the fly. See [Public REST API](../backend/api/rest-api.md).

The frontend never talks to OpenSearch or S3. It calls the API through one `$fetch` instance from the `risBackend` plugin, which points at `NUXT_PUBLIC_RIS_BACKEND_URL`, marks each request with the `X-RIS-PORTAL: true` header and, on the server side only, adds HTTP basic auth when `NUXT_BASIC_AUTH` is set. See [Frontend application architecture](../frontend/app-architecture.md).

## One backend binary, two modes

The backend is one Spring Boot application with two ways to run:

- **Server mode** (default): it serves the REST API, Swagger UI, actuator endpoints (`health`, `info`, `prometheus`) and the N-Lex SOAP endpoint on port 8080.
- **Task mode**: when it is started with one or more `--task <target>` arguments, a `CommandLineRunner` runs those tasks in order through `ImportTaskProcessor` and then exits the JVM with the job's return code. Targets cover imports per document kind (`import_norms`, `import_caselaw`, `import_literature`, `import_administrative_directive`), sitemap generation, ECLI sitemaps and bulk snapshots. The ADR describes these as Kubernetes CronJobs, so scheduling is done by the deployment and is not part of this repository.

The application also enables Spring scheduling (`@EnableScheduling`). Nothing in the main code uses `@Scheduled` at the moment, so periodic work runs only through task mode.

## State and persistence

| Store | Owner | Contents |
| --- | --- | --- |
| Per-kind S3 buckets (norms, case law, literature, administrative directives) | Upstream systems write, the portal reads | Source XML, attachments, changelog JSON files |
| Portal bucket | Portal | Import status files (last processed changelog per kind), generated sitemaps and other portal outputs |
| Public files bucket | Portal | Publicly downloadable files such as bulk exports |
| OpenSearch | Portal | One index per kind (`norms`, `articles`, `caselaws`, `literature`, `administrative_directive`) plus the `documents` alias that spans them |

ADR 0015 says the import status lives in an OpenSearch metadata index. The current code stores it as a JSON status file in the portal bucket (`IndexStatusService`), so the S3 buckets plus that status file are the source of truth. The OpenSearch index can always be rebuilt from them with a full reindex.

Locally, `docker compose up -d` starts a single-node OpenSearch 2.11 with the security plugin disabled, plus OpenSearch Dashboards. In the `e2e` profile the backend imports fixtures from `backend/e2e-data` from the local filesystem instead of S3. See [Local development](../operations/local-development.md).

## Cross-cutting concerns

- **Configuration**: Spring profiles (`dev` by default; `staging`, `uat`, `production`, `prototype`, `e2e`). `application.yaml` lists every property, with empty defaults that the environment-specific files or secrets fill in. The frontend uses Nuxt `runtimeConfig`, overridden by `NUXT_*` environment variables.
- **Security**: API keys, the portal header and rate limiting in the backend, `nuxt-security` headers in the frontend. See [API security and rate limiting](../backend/api/security-and-rate-limiting.md).
- **Observability**: Sentry in both apps, PostHog analytics behind consent, Prometheus metrics, ECS-structured logs. See [Observability and analytics](../integrations/observability-and-analytics.md).
- **Language**: domain terms stay German in code (ADR 0024), for example `Rechtsprechung`, `Zitierungen`, `Fassung`. See [Document kinds and identifiers](../concepts/document-kinds-and-identifiers.md).

## Architecture decision records

`doc/adr/` holds numbered ADRs. The ones that shape the current architecture most:

- 0006: one universal search endpoint across document kinds (the `documents` alias)
- 0008: manifestations are the primary entity for legislation
- 0013 / 0015: S3 → OpenSearch synchronization through polled changelogs, no message queue
- 0016: feature flags instead of profiles (`privateFeaturesEnabled` in the frontend)
- 0017: no OAuth2 in backend or frontend
- 0022: frontend types generated from the OpenAPI spec
- 0024: German for domain-specific terms
- 0025: Java 25
- 0026: frontend analytics with PostHog
