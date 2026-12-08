---
type: security
title: API security and rate limiting
description: Who may call the backend API in which environment. Covers the per-profile Spring Security filter chains, X-Api-Key authentication in production, CORS, the CSP header, the in-memory per-IP rate limiter, and the frontend's nuxt-security headers and basic auth.
tags: [security, backend, api-keys, cors, csp, rate-limiting, frontend]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-08T12:57:25.389Z
sources:
  - id: openwiki-source-02bdf89eda9e8b2d02a583f0
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/client/posthog/PostHogClient.java
  - id: openwiki-source-2154834ff89c941d00ac8e4f
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/config/CorsConfig.java
  - id: openwiki-source-73ac12375e8bd85f13135edc
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/config/ratelimiting/RateLimitFilter.java
  - id: openwiki-source-4400ac00a0d1a31f66a7d356
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/config/security/ApiKeyRequestMatcher.java
  - id: openwiki-source-a28fd5394c7970fd2605916c
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/config/security/AuthProperties.java
  - id: openwiki-source-edf87a691f861431f66ae972
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/config/SecurityConfig.java
  - id: openwiki-source-fe3258519d58043910d6b145
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/config/WebMvcConfig.java
  - id: openwiki-source-c3311e6401c983044598bddc
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/controller/ApiMetricsFilter.java
  - id: openwiki-source-ff58418d5e9f3eab053f1f75
    resource: repo://backend/src/main/resources/application.yaml
  - id: openwiki-source-22c0adfe3586748db6be2c3f
    resource: repo://frontend/src/server/api/feedback.post.ts
  - id: openwiki-source-361f96a4905c2b7d4bd4f5e5
    resource: repo://frontend/src/server/utils/sameOriginUrl.ts
generated: { by: "claude-code", at: "2026-12-08T12:57:25.389Z" }
---

# API security and rate limiting

The backend has no user accounts. OAuth2 was removed in ADR 0017. Access control depends on the Spring profile, plus pre-shared API keys in production. The frontend has its own headers and rate limiter through `nuxt-security`.

## Filter chains per profile

`SecurityConfig` defines one `SecurityFilterChain` bean per group of profiles:

| Profiles | Who may call what |
| --- | --- |
| `dev`, `e2e`, `test` | Everything is permitted |
| `prototype`, `staging`, `uat` | `/actuator/**`, `/nlex`, `/v1/**`, Swagger UI and `/v3/api-docs/**` are public. Everything else requires authentication |
| `production` | `/actuator/**`, `/.well-known/**`, `/swagger-ui/**`, `/v3/**`, `/api/**` are public, as are requests whose `X-Api-Key` header matches a configured key. **Everything else, including `/v1/**`, requires authentication** |

So in production the `/v1` API answers only callers with a valid API key, such as the portal frontend's deployment or registered partners. In staging and UAT the application itself leaves the API open. Access to those environments can additionally be restricted by basic auth at the infrastructure level, which this repository doesn't configure (see the frontend section below).

For the non-production chains, `applyCommonConfiguration` does two things:

- **CSRF** stays enabled, except for `/actuator/**`, `/nlex` and `/v1/feedback`. The feedback endpoint is called statelessly from external clients, so session-cookie CSRF protection adds nothing there.
- **Content-Security-Policy** is set from `app.security.csp-header`, a strict `default-src 'none'` policy. Swagger UI and the API docs pages are served from the backend too, so the policy allows `'self'` scripts and styles and permits `connect-src` to `https://testphase.rechtsinformationen.bund.de` for "try it out".

The production chain does not call `applyCommonConfiguration`, so Spring's defaults apply there. Keep this in mind when you change headers or CSRF exemptions: a change to the common method does not reach production.

## API keys

`ApiKeyRequestMatcher` reads the `X-Api-Key` header. Each configured key has a clear-text `prefix` and a PBKDF2 `hash` of the secret (`Pbkdf2PasswordEncoder.defaultsForSpringSecurity_v5_8()`). The matcher picks the first key whose prefix the header starts with, strips the prefix and checks the remainder against the hash. Keys are bound from `server.api-keys` through `AuthProperties`. `application.yaml` defaults this list to empty, and real keys come from the environment's secret store. `doc/readme/api-keys.md` explains how to create a key.

An `AuthenticationManager` bean is declared only so that Spring Boot does not create its default in-memory user.

## CORS

`CorsConfig` registers different mappings per profile:

- `staging`, `uat`, `production`: `/v1/**` allows `GET`, `HEAD`, `OPTIONS` with credentials, and only from `server.front-end-url`, `server.docs-url` and `server.cms-url`.
- `prototype`, `dev`, `e2e`: `/v1/**` is open to any origin for safe methods. `POST /v1/feedback` is allowed from the frontend and docs origins, and Swagger and `/v3/api-docs/**` from the docs origin.

## Rate limiting

`RateLimitFilter` is a `OncePerRequestFilter` that counts requests per client IP (`request.getRemoteAddr()`) in a Caffeine cache. Each entry expires a fixed time after it was created, so the window is fixed and starts with the first request; later requests do not extend it. Once the count reaches the limit, the filter answers `429` until the entry expires. The 429 carries a `Retry-After` header with the seconds left in that IP's window, rounded up and at least 1, so a client that waits that long is not limited again. Only the initial dispatch is counted (async and error re-dispatches are skipped), and requests under the actuator base path are never limited.

`WebMvcConfig` registers two instances:

| Filter | Scope | Default limit (`application.yaml`) |
| --- | --- | --- |
| `defaultRateLimitFilter` | all paths | 600 requests / 60 s (`rate-limit.default`) |
| `feedbackRateLimitFilter` | `/v1/feedback` | 5 requests / 60 s (`rate-limit.feedback`) |

The counters live in memory in each pod. They are not shared across replicas and they reset on restart. Behind a proxy, `getRemoteAddr()` is only the real client IP if the server is set up to use forwarded headers.

`WebMvcConfig` also adds a trailing-slash filter that answers `308 Permanent Redirect` from `/path/` to `/path`.

## The portal header is not a credential

The frontend sends `X-RIS-PORTAL: true` with every API call. The backend reads it only in `ApiMetricsFilter` (active when `posthog.track-api-calls=true`), to leave portal traffic out of the API usage events: `PostHogClient.submitApiEvent` drops every request marked as a portal request, so the sampled `api_call_performed` events only count external clients. It grants no access and does not bypass rate limiting. See [Observability and analytics](../../integrations/observability-and-analytics.md).

## Frontend side

- `nuxt-security` (`frontend/config/security.ts`) sets a nonce-based CSP with `'strict-dynamic'`, allows PostHog and Sentry hosts, sets `referrerPolicy: same-origin`, and turns on `strict` mode in production. Its own rate limiter allows 600 tokens per minute per client, with localhost exempt in development.
- `NUXT_BASIC_AUTH`: when the infrastructure protects the API with basic auth (non-public environments), the Nuxt server sends these credentials on its server-side API calls. Browser-side calls never get them. See [Frontend application architecture](../../frontend/app-architecture.md).
- The Nitro routes `POST /api/feedback` and `POST /api/consent` redirect back to the referring page. They check the target with `getSameOriginUrl`, so the endpoints can't be used as open redirects.

## Tests

- `ApiKeyIntegrationTest`, `CSPHeadersIntegrationTest`, `TrailingSlashFilterIntegrationTest` and the `config/ratelimiting` integration tests in `backend/src/integrationTest`.
- `frontend/src/server/utils/sameOriginUrl.spec.ts`, `api/feedback.post.spec.ts`.
