---
type: workflow
title: Search UI
description: How the /suche and /erweiterte-suche pages work. The URL query is the single source of search state, composables map it to the matching backend endpoint and parameters, searches run once at load and again on every URL change, a loading indicator mimics a page load, plus filters, drawers, result components per kind, page clamping and search tracking.
tags: [frontend, search, nuxt, composables, filters, routing, tracking]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-08T12:57:25.389Z
sources:
  - id: openwiki-source-06ef26486d6e85df2d753e9f
    resource: repo://frontend/src/components/search/CourtFilter.vue
  - id: openwiki-source-0cd6f44c831f0a4cdace9043
    resource: repo://frontend/src/components/search/NormSearchResult.vue
  - id: openwiki-source-483268e70c73a7dfa1dbcb48
    resource: repo://frontend/src/composables/useSearchLoadingIndicator.ts
  - id: openwiki-source-6fddce47efac7e2e2f50f4ca
    resource: repo://frontend/src/composables/useSearchTracking.ts
  - id: openwiki-source-a0ae97bb2b6ab733a344f576
    resource: repo://frontend/src/composables/useSimpleSearch.ts
  - id: openwiki-source-9f5681286c9bc11f161f2abc
    resource: repo://frontend/src/composables/useSimpleSearchRouteParams.ts
  - id: openwiki-source-e41b87724585cb2a501a2902
    resource: repo://frontend/src/pages/erweiterte-suche/index.vue
  - id: openwiki-source-7f95d98aae9e179a0bd5ee61
    resource: repo://frontend/src/utils/search/searchResults.ts
generated: { by: "claude-code", at: "2026-12-08T12:57:25.389Z" }
---

# Search UI

There are two search pages:

| Page | Route | Backend | Composables |
| --- | --- | --- | --- |
| Simple search | `/suche` | simple search endpoints (see [Simple search](../backend/search/simple-search.md)) | `useSimpleSearchRouteParams`, `useSimpleSearch` |
| Advanced search | `/erweiterte-suche` | `/v1/document/lucene-search[/<kind>]` (see [Advanced search](../backend/search/advanced-search.md)) | `useAdvancedSearchRouteParams`, `useAdvancedSearch` |

The search box on the start page and on the error page leads to `/suche?query=…`.

## The URL is the state

Search state lives **only in the route query**. `useSimpleSearchRouteParams()` reads `query`, `documentKind`, `typeGroup`, `court`, `dateFilterType`/`dateFilterFrom`/`dateFilterTo`, `sort`, `itemsPerPage` and `pageIndex` from `route.query` as computed values, falling back to `SIMPLE_SEARCH_DEFAULTS`. It also returns `navigateToSearch(partial, { replace? })`, which merges the changes into the current parameters and calls `navigateTo`. Every user action, such as a new query, another category, a filter, sort or page, is a navigation. So back/forward and shared links always reproduce the search, and the server can render the first result page.

Inputs keep local drafts until they are submitted: the query text and the date filter use plain refs, and the mobile filter and sort drawers use `useDraftValue`, which resets when the drawer closes. A draft only reaches the URL through `navigateToSearch`.

## Running the search

```ts
const { searchResults, submitSearch, status } = await useSimpleSearch(
  query, documentKindAndGroup, strictDateFilter, court, { itemsPerPage, sort, pageIndex });

await submitSearch();                              // initial load, also during SSR
watch(() => route.query, () => submitSearch());   // every later URL change
```

- `useSimpleSearch` picks the endpoint from the document kind: `/v1/rechtsprechung`, `/v1/legislation`, `/v1/literaturnachweise`, `/v1/administrative-directive`, or `/v1/document` for "All". It builds `searchTerm`, `size`, `pageIndex`, `sort`, and the date range from the date filter. For case law it adds `typeGroup` (unless it is `all`) and `court`. For "All" and norms it always sends `mostRelevantOn=<today in Germany>`, so each law shows only its currently relevant version.
- `useRisBackend` is called with `watch: false, immediate: false` (and `dedupe: "defer"` for advanced search). The page decides when to search, because Nuxt's default watching reloads too eagerly.
- **Page clamping.** If a page comes back empty while `totalItems > 0`, for example after a larger page size, the page navigates (with `replace`) to the last page that has results.
- **Loading indicator.** A query-only navigation doesn't re-create the page component, so Nuxt would end its global loading bar right away. `useSearchLoadingIndicator(status)` starts it again on `page:loading:end` while the search is `pending`, and ends it when the search is done. `isSearching` also drives the search button's loading state. These two pages are the documented exception to "fetch only at page level" (see [Frontend application architecture](app-architecture.md#data-loading-convention)).

Advanced search works the same way. It additionally loads `/v1/statistics` for document counts, and `buildLuceneQuery` combines the user's query with the date filter.

## Filters and controls (`components/search/`)

| Component | Purpose |
| --- | --- |
| `SimpleSearchInput` | Query box with submit |
| `CategoryFilter` | Document kind, plus the case law type group (`caselaw.urteil`, …). The value is encoded as `<kind>.<group>` |
| `CourtFilter` | Court autocomplete. Loads `/v1/rechtsprechung/courts?prefix=…` itself, on demand |
| `DateFilter` | No filter, a single date, a period, or before/after. Values are checked with `isStrictDateFilterValue` before they're used |
| `SortSelect`, `SortOptionsRadioGroup`, `ItemsPerPageRadioGroup` | Sort and page size (desktop selects, mobile radio groups) |
| `MobileActionDrawer` | Filter and sort drawers on small screens |
| `DataFieldPicker`, `DataFieldList`, `OperatorsHelp` | Advanced search: insert field codes (`queryableDataFields`, for example `AZ:`), explain the operators |
| `SearchResult` + `NormSearchResult`, `CaselawSearchResult`, `LiteratureSearchResult`, `AdministrativeDirectiveSearchResult` | One component per kind. They show the highlighted `textMatches` (`<mark>`), and for norms the matching articles. Highlights are sanitized with `processSnippet` and `SEARCH_SNIPPET_ALLOWLIST` (`b`, `i`, `mark`) and rendered with `UiHtmlContent`, see [Frontend HTML processing pipeline](html-processing.md#snippets-processsnippet) |
| `SearchResultHeader` | Result count and sort |

Sub-filters (court, type groups) are only shown for case law, administrative directives and literature. `useSearchResultSections` and `utils/search/searchResults.ts` group and format results, and `useSearchBackLink` lets detail pages link back to the exact result list.

## Tracking and SEO

- `useSearchTracking().trackSearch({ query, documentKind })` sends a `search_submitted` event through PostHog (only with consent, see [Observability and analytics](../integrations/observability-and-analytics.md)). Empty queries are not tracked, and neither is a search identical to the current one, so paging or sorting doesn't create events.
- `useSearchSeo` sets the title and description from the query, document kind and page.

## Tests

- Unit: `useSimpleSearch.spec.ts`, `useSimpleSearchRouteParams.spec.ts`, `useAdvancedSearch*.spec.ts`, `useSearchLoadingIndicator.spec.ts`, `useSearchTracking.spec.ts`, and component specs in `components/search/`.
- E2E: `e2e/suche.spec.ts`, `e2e/erweiterteSuche.spec.ts`. Small-screen drawers are covered by mobile-only tests, which need a mobile project (see [Frontend and E2E testing](../testing/frontend-testing.md)).
