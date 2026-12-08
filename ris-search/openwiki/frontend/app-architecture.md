---
type: architecture
title: Frontend application architecture
description: How the Nuxt portal frontend is structured. Covers the src/ layout, file-based routes and layouts, the page-level data loading convention, the risBackend $fetch plugin and useRisBackend, generated API types, Nitro server routes, runtime config and NUXT_* variables, the privateFeaturesEnabled flag, Markdown-backed static pages and the container entrypoint.
tags: [frontend, nuxt, vue, architecture, data-loading, ssr, config]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-08T12:57:25.389Z
sources:
  - id: openwiki-source-fffeb0bedc741a5bdec1d9e7
    resource: repo://frontend/config/runtimeConfig.ts
  - id: openwiki-source-cc3f1d0259a2efebbe62cecf
    resource: repo://frontend/Dockerfile
  - id: openwiki-source-9a8f3285e8869abc774cbc65
    resource: repo://frontend/e2e/errorPage.spec.ts
  - id: openwiki-source-072fde324c5e2db471beefc4
    resource: repo://frontend/nuxt.config.ts
  - id: openwiki-source-1047363cf615000e4c9bb694
    resource: repo://frontend/package.json
  - id: openwiki-source-853b8a0d4304731a82a190da
    resource: repo://frontend/src/composables/usePrivateFeaturesFlag.ts
  - id: openwiki-source-89623cc6de767098c456e7b2
    resource: repo://frontend/src/composables/useRisBackend.ts
  - id: openwiki-source-d93c635299e7be7b738de5a1
    resource: repo://frontend/src/pages/gerichtsentscheidungen/%5BdocumentNumber%5D.vue
  - id: openwiki-source-6e10d1d444aa5017b36e6174
    resource: repo://frontend/src/pages/impressum/index.vue
  - id: openwiki-source-0c3768b5e008f9c3a7ba48e6
    resource: repo://frontend/src/plugins/risBackend.ts
  - id: openwiki-source-2b8bde42096e5a32b12e99b0
    resource: repo://frontend/src/server/api/consent.post.ts
  - id: openwiki-source-c3b831bf10ada66a56e8175c
    resource: repo://frontend/src/server/routes/robots.txt.get.ts
  - id: openwiki-source-a3e8f63586275fb42c898b18
    resource: repo://frontend/src/types/api.ts
  - id: openwiki-source-17d7a2c02c5595ab768e3939
    resource: repo://frontend/src/utils/pageError.ts
  - id: openwiki-source-a898904f84c5914efef69e35
    resource: repo://frontend/start.sh
generated: { by: "claude-code", at: "2026-12-08T12:57:25.389Z" }
---

# Frontend application architecture

The portal frontend (`frontend/`) is a server-side rendered Nuxt app written in TypeScript, with Tailwind and its own components (no component library, see [UI components and styling](ui-components.md)). pnpm is the package manager. `nuxt.config.ts` sets `srcDir: "src/"` and `serverDir: "src/server"`, and pulls its larger sections from `frontend/config/*.ts` (`runtimeConfig`, `security`, `sentry`, `posthogConfig`, `sitemap`, `appHead`, `icons`). Nuxt auto-imports composables, utils and components, so most files have no imports for them.

## Layout of `src/`

| Path | Contents |
| --- | --- |
| `pages/` | File-based routes (see below) |
| `layouts/` | `default`, `document` (detail pages), `breadcrumbPage`, `markdownPage` |
| `components/` | `app/` (header, footer, menus, skip links), `search/`, `documents/`, `analytics/` (consent and feedback), `staticContent/` and `prose/` (components usable from Markdown), and `ui/` (portable components, see [UI components and styling](ui-components.md)) |
| `composables/` | `useRisBackend`, search state, SEO per kind, tracking, consent, … |
| `utils/` | Pure helpers per document kind (`caseLaw.ts`, `norm.ts`, …), the HTML processing pipeline (`utils/html/`, see [Frontend HTML processing pipeline](html-processing.md)), page errors (`pageError.ts`), search helpers (`utils/search/`), formatting |
| `types/` | `api-generated.d.ts` (generated from OpenAPI) and `api.ts` (hand-written aliases and generics on top) |
| `middleware/` | `normsRisAbbreviationRedirect` |
| `plugins/` | `risBackend` (`$fetch` instance) |
| `server/` | Nitro routes and plugins |
| `public/` | Static assets, `openapi.json`, `robots.*.txt` |

## Routes

| Route | Page |
| --- | --- |
| `/`, `/startseite-v2` | Start page, plus a second variant of it |
| `/suche`, `/erweiterte-suche` | Simple and advanced search, see [Search UI](search-ui.md) |
| `/gesetze/eli/{…}/{language}[/{eId}]` | Norm expression and single article |
| `/gesetze/eli/{jurisdiction}/{agent}/{year}/{naturalIdentifier}` | Norm work (version overview) |
| `/gesetze/{risAbbreviation}` | Redirects to the current expression |
| `/gerichtsentscheidungen/{documentNumber}` | Case law decision |
| `/literaturnachweise/{documentNumber}` | Literature reference |
| `/verwaltungsregelungen/{documentNumber}` | Administrative directive |
| `/translations`, `/translations/{id}` | English translations |
| `/impressum`, `/datenschutzerklaerung`, `/barrierefreiheit`, `/kontakt`, `/ueber`, `/einfuehrung`, `/leichte-sprache`, `/gebaerdensprache`, `/open-source`, `/nutzungstests…`, `/feedback`, `/cookie-einstellungen` | Static content pages |

Document pages are described in [Document detail pages](document-pages.md).

**Static content pages** are a `content.md` next to an `index.vue`. The page imports the Markdown with `?raw` and passes it to the `markdown-page` layout, which renders it through `@nuxtjs/mdc`. Components under `staticContent/` and `prose/` named `*.global.vue` can be used inside the Markdown. Editors therefore change text in `content.md`, and SEO is set in `index.vue` with `useSeo`.

`app.vue` sets the title template `"<page> — Rechtsinformationen des Bundes"` and renders skip links. Pages declare their skip-link targets in `definePageMeta({ skipLinks })`.

## Talking to the backend

- **`plugins/risBackend.ts`** creates one `$fetch` instance with `baseURL = runtimeConfig.public.risBackendUrl`. Every request gets `X-RIS-PORTAL: true`. On the server only, it also gets `Authorization: Basic <NUXT_BASIC_AUTH>` if that is set. Browser requests never carry the credentials. If you need your own `onRequest` hooks, use `extendOnRequest(...)` so the default hooks stay in place.
- **`useRisBackend`** is `createUseFetch` bound to that instance, so it behaves like `useFetch` (SSR payload transfer, `data`/`error`/`status`/`execute`) but always targets the API.
- **`useBackendUrl(path)`** builds an absolute API URL for places that use plain `$fetch`, for example Nitro routes.
- **Types**: `pnpm generate-api-types` regenerates `src/types/api-generated.d.ts` from `src/public/openapi.json` (ADR 0022). `types/api.ts` exports the schema aliases the code uses (`Rechtsprechung`, `LegislationExpression`, `JSONLDList<T>`, `SearchResult<T>`, …). See [Public REST API](../backend/api/rest-api.md#openapi-spec-and-frontend-types).

### Data loading convention

Pages load their data **at the top level of `<script setup>` with `await`**. Independent requests run in parallel with `Promise.all`, and the page calls `throw createPageError(...)` as soon as a fetch fails. The page therefore renders only once its data exists, and needs no loading states or missing-data branches. The case law page, for example, loads the JSON metadata with `useRisBackend` and the `.html` rendition with `useDocumentHtml` in parallel and throws on either error. `useDocumentHtml` and its siblings fetch and process the HTML inside `useAsyncData` and return plain data, so the page never parses HTML itself.

`createPageError` (`utils/pageError.ts`) wraps `createError` and marks the error as `fatal`. Nuxt only shows the error page for a non-fatal error during server rendering. Thrown on the client, for example after navigating from search results to a document that fails to load, a plain `createError` left a blank page. The detail pages and the translation page use `createPageError` for their fetch errors for that reason. `e2e/errorPage.spec.ts` opens each document kind from the search results with its `.html` request stubbed to 404 and expects the not-found page.

Components fetch their own data only when there is a reason to. The documented exceptions are the court filter (`components/search/CourtFilter.vue`), which loads suggestions on demand, and the two search pages. Those re-run searches without navigating, so they imitate a page load with `useLoadingIndicator()` and a loading state on the search button. Errors from `createPageError`/`createError` end up in `src/error.vue`, which shows a not-found or generic error view with a search box.

## Server side (Nitro)

| Route | Purpose |
| --- | --- |
| `POST /api/feedback` | Form-post fallback: forwards to `POST /v1/feedback`, then redirects back to the same-origin referrer with `?feedback=sent|error` |
| `POST /api/consent` | No-JavaScript fallback: sets the same consent cookie PostHog writes on the client, then redirects to a same-origin path |
| `GET /robots.txt` | Serves `robots.staging.txt` when private features are on and `robots.public.txt` otherwise. If the user agent is `DG_JUSTICE_CRAWLER` (the EU ECLI crawler), it proxies the backend's `/v1/eclicrawler/robots.txt` |
| `GET /healthcheck` | Returns `true` |

`server/plugins/errorHandler.ts` logs every Nitro error with its path.

## Configuration

`config/runtimeConfig.ts` lists the runtime keys. Each one can be overridden with a `NUXT_…` environment variable at runtime:

| Key | Env var | Use |
| --- | --- | --- |
| `public.risBackendUrl` | `NUXT_PUBLIC_RIS_BACKEND_URL` | API base URL (local: `http://localhost:8080`) |
| `basicAuth` | `NUXT_BASIC_AUTH` | Server-side credentials for a basic-auth-protected API |
| `public.privateFeaturesEnabled` | `NUXT_PUBLIC_PRIVATE_FEATURES_ENABLED` | Feature flag for unreleased features |
| `public.sentryDSN`, `public.sentryEnvironment` | `NUXT_PUBLIC_SENTRY_…` | Sentry, see [Observability and analytics](../integrations/observability-and-analytics.md) |

**`privateFeaturesEnabled`** (read with `usePrivateFeaturesFlag()`) replaced profile-based builds (ADR 0016). It switches on unreleased UI on the start page, in the menus and footer, in norm search results, on article and expression pages, and for *Zitierungen* on decisions, and it selects the staging `robots.txt`. E2E tests run with it set to `true`.

## Build and runtime

The Dockerfile builds with `nuxt build` and copies `.output/` into a Chainguard Node image. `start.sh` reads `NUXT_BASIC_AUTH` from `/etc/secrets/basic-auth/secret` if it isn't set already, then runs `node --import sentry.server.config.mjs server/index.mjs` so Sentry is loaded before the server starts. Type checking runs as part of the build (`typescript.typeCheck: "build"`), and spec files are excluded from the app with `ignore`.

## Related

- [Search UI](search-ui.md), [Document detail pages](document-pages.md), [UI components and styling](ui-components.md)
- [Frontend and E2E testing](../testing/frontend-testing.md)
- [API security and rate limiting](../backend/api/security-and-rate-limiting.md#frontend-side) for `nuxt-security`
