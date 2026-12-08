---
type: integration
title: Observability and analytics
description: What the portal reports and where. Covers Sentry in the Nuxt app (noise filtering, source maps) and in Spring Boot (actuator traces dropped), opt-in PostHog analytics with consent handling, typed custom events, anonymous feedback and sampled API-call events, actuator and Prometheus, ECS-structured and request logging, and the Grafana alert for import CronJobs.
tags: [observability, sentry, posthog, analytics, logging, prometheus, grafana, privacy]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-08T12:57:25.389Z
sources:
  - id: openwiki-source-be639bdf576a7cfa2e9b93b2
    resource: repo://.github/workflows/backend.yml
  - id: openwiki-source-ba745d6763ecb9e9c03b6f85
    resource: repo://.github/workflows/frontend.yml
  - id: openwiki-source-02bdf89eda9e8b2d02a583f0
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/client/posthog/PostHogClient.java
  - id: openwiki-source-55aed900fad05afa08ac3e64
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/config/httplogs/RequestLogger.java
  - id: openwiki-source-687a03f528aadeec7a0e6754
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/config/posthog/PostHogConfig.java
  - id: openwiki-source-b9af784e3ceddbf27f413ed7
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/config/SentryConfig.java
  - id: openwiki-source-ff58418d5e9f3eab053f1f75
    resource: repo://backend/src/main/resources/application.yaml
  - id: openwiki-source-718dfe5ff5bf899a8a50f9cd
    resource: repo://frontend/config/posthog.ts
  - id: openwiki-source-de312ecdff5631abf0da9167
    resource: repo://frontend/config/sentry.ts
  - id: openwiki-source-5184b693d0ce16e5c8a6e1f1
    resource: repo://frontend/sentry.client.config.ts
  - id: openwiki-source-84a4d29de283bbe3102471af
    resource: repo://frontend/src/composables/useConsent.ts
  - id: openwiki-source-d9d301dd089d29c45369008c
    resource: repo://frontend/src/composables/useTracking.ts
  - id: openwiki-source-3ef5448fe24c082dccd02bc2
    resource: repo://frontend/src/utils/sentry.ts
  - id: openwiki-source-db9ed9cc58281d720119342e
    resource: repo://grafana/jobFrequencyCheckProd.json
generated: { by: "claude-code", at: "2026-12-08T12:57:25.389Z" }
---

# Observability and analytics

| Concern | Frontend | Backend |
| --- | --- | --- |
| Errors and traces | Sentry (`@sentry/nuxt`) | Sentry (`sentry-spring-boot-starter-jakarta`, logback appender) |
| Product analytics | PostHog (`@posthog/nuxt`), opt-in | PostHog Java client: anonymous feedback, sampled API-call events |
| Metrics | — | Actuator `health`, `info`, `prometheus` (Micrometer) |
| Logs | Nitro error hook → stdout | ECS-structured JSON on the console, plus a request log filter |
| Alerting | — | Grafana alert on CronJob freshness (`grafana/`) |

## Sentry

**Frontend.** Sentry is enabled in production builds (`config/sentry.ts`, `enabled: isProduction`). Source maps are generated hidden and uploaded only when `SENTRY_UPLOAD_SOURCEMAPS=true` and `SENTRY_AUTH_TOKEN` are set. The client SDK starts only if `NUXT_PUBLIC_SENTRY_DSN` is set (`sentry.client.config.ts`). The server SDK is preloaded with `node --import sentry.server.config.mjs` (see [Frontend application architecture](../frontend/app-architecture.md#build-and-runtime)). Noise is filtered in three places:

- `thirdPartyErrorFilterIntegration` with the application key `ris-search` (also set as `applicationKey` in `config/sentry.ts`, so the build marks our own code): errors whose stack contains frames from third-party code, such as browser extensions or injected scripts, are dropped (`drop-error-if-contains-third-party-frames`).

- `ignoreErrors`: chunk-load failures after a deployment (Nuxt reloads the page on its own), background failures fetching Nuxt's build manifest, and Microsoft Safe Links scanner errors.
- `beforeSend` → `shouldSuppressSentryEvent` (`utils/sentry.ts`): drops `AbortError`s, including ones wrapped in up to five `cause` levels, which happen when users leave a page while it's loading. It also drops 3xx/4xx Nuxt error pages, such as `createError({ status: 404 })`, including errors serialized from the server. Plain non-Nuxt `Error`s are always reported.

**Releases.** Frontend and backend share one Sentry project and one release, named after the commit SHA. Only the frontend workflow creates it, on `main`, before the build so the source map upload can attach to it. It installs the `sentry` CLI (pinned with `SENTRY_CLI_VERSION`, 4.0.0) and runs `sentry release create` and `sentry release set-commits --local`, which reads the commits from the full-depth checkout. The backend workflow only bakes `SENTRY_RELEASE=<sha>` into the image.

**Backend.** `application.yaml` sets the release and environment from `SENTRY_RELEASE` and `SENTRY_ENVIRONMENT`, a 1% trace sample rate, and `minimum-event-level: error`. `SentryConfig` returns a trace sample rate of 0 for `/actuator/**`, so health checks and Prometheus scrapes create no transactions. Exceptions that `ControllerExceptionHandler` maps to 500 are logged at error level and therefore reach Sentry through the logback integration.

## PostHog (ADR 0026)

Principles from the ADR, as implemented:

- **Opt-in only.** `config/posthog.ts` starts PostHog opted out (`opt_out_capturing_by_default`, `opt_out_persistence_by_default`). Autocapture, heatmaps, session recording, surveys, exception capture and feature flags are all off. Only page views (`history_change`) and page leaves are captured, after consent.
- **EU cloud is hardcoded** (`https://eu.i.posthog.com`) in the frontend config and in the backend `PostHogConfig`. The only setting is the project key. PostHog is off when the key is empty.
- **Consent.** PostHog stores the decision in its own cookie (`CONSENT_COOKIE_NAME`). `useConsent()` reads that cookie during SSR, so the banner (`ConsentBanner`) renders correctly before hydration. It calls `opt_in_capturing`/`opt_out_capturing` on change. Without JavaScript, the banner posts to `/api/consent`, which writes the same cookie format (see [Frontend application architecture](../frontend/app-architecture.md#server-side-nitro)).
- **Typed custom events.** `useTracking()` can only send events declared in `TrackingEvents`. Right now that's only `search_submitted { query, document_kind }`, with document kinds named after the frontend routes (`gesetze`, `gerichtsentscheidungen`, …). See [Search UI](../frontend/search-ui.md#tracking-and-seo).
- **Anonymous feedback.** The feedback form (`FeedbackForm.global.vue`, `useFeedback`, or the no-JS fallback `/api/feedback`) posts to the backend's `POST /v1/feedback`. `PostHogClient.submitFeedback` captures it without a user ID, linked to the configured survey ID. The feedback controller and service exist only in the `test` and `prototype` profiles, and so does the real PostHog client bean.
- **API usage events.** When `posthog.track-api-calls=true`, `ApiMetricsFilter` sends one `api_call_performed` event per `/v1/**` request (CORS preflights excluded) with the path and the user agent. Requests from the portal itself (`X-RIS-PORTAL: true`) are dropped in `PostHogClient.submitApiEvent`, so the events only measure external API clients. Events are sampled with `posthog.api-calls-sample-rate`, and each event carries its `sample_rate` so totals can be scaled back up.

## Metrics and logs

- **Actuator**: `management.endpoints.web.exposure.include: health,info,prometheus`. Actuator paths are public in every security chain, exempt from rate limiting and excluded from Sentry tracing.
- **Structured logging**: `logging.structured.format.console: ecs`, so the console prints Elastic Common Schema JSON, with a few noisy ECS fields excluded.
- **Request log**: `config/httplogs/RequestLogger` (a `GenericFilterBean`) logs `{uri, query, status}` as JSON at TRACE level after each request, skipping ignored paths. The package's log level is set to TRACE in `application.yaml`, so these lines are on wherever that file is used.
- **Import job alerting**: the backend doesn't monitor its own CronJobs. `grafana/jobFrequencyCheckProd.json` and `…NonProd.json` define a Grafana alert on `kube_cronjob_status_last_successful_time` for `ris-search-(index|bulk)-.*` that fires when a job that has succeeded before hasn't succeeded for 8 hours. `grafana/grafana.md` documents how the folder, permissions and alert were provisioned through the Grafana API. Contact points live in the platform team's Terraform.

## Related

- Import job semantics: [S3-to-OpenSearch index sync](../backend/ingestion/index-sync-pipeline.md)
- Header and CSP allowances for PostHog and Sentry hosts: [API security and rate limiting](../backend/api/security-and-rate-limiting.md#frontend-side)
