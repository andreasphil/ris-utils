---
type: testing
title: Frontend and E2E testing
description: How the frontend is tested. Covers Vitest unit tests in the Nuxt environment with Testing Library and renderSuspended, coverage exclusions kept in sync with Sonar, Playwright E2E projects (chromium, firefox, webkit, a Firefox-based 320px mobile project, staging smoke tests), the isMobileTest and privateFeaturesEnabled fixtures, axe accessibility checks, ticket tags, and running E2E locally.
tags: [testing, frontend, vitest, playwright, e2e, accessibility, storybook]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-08T12:57:25.389Z
sources:
  - id: openwiki-source-ca04911f6e4b45f5834a6f2e
    resource: repo://.github/workflows/e2e.yml
  - id: openwiki-source-1e9596d9a6d0353dac6c41ba
    resource: repo://frontend/e2e/accessibility.spec.ts
  - id: openwiki-source-9a8f3285e8869abc774cbc65
    resource: repo://frontend/e2e/errorPage.spec.ts
  - id: openwiki-source-bba4613cf630522096870800
    resource: repo://frontend/e2e/utils/fixtures.ts
  - id: openwiki-source-1047363cf615000e4c9bb694
    resource: repo://frontend/package.json
  - id: openwiki-source-2090dca405aa9c3acd6c7ff8
    resource: repo://frontend/playwright.config.ts
  - id: openwiki-source-eb60aa9dbc6919d1dd070d7f
    resource: repo://frontend/sonar-project.properties
  - id: openwiki-source-f6ccde2440cc497427ba6702
    resource: repo://frontend/vitest.config.ts
generated: { by: "claude-code", at: "2026-12-08T12:57:25.389Z" }
---

# Frontend and E2E testing

## Unit tests (Vitest)

`vitest.config.ts` uses `defineVitestConfig` from `@nuxt/test-utils` with `environment: "nuxt"` on jsdom, so auto-imports, `useRuntimeConfig`, plugins and so on are available in tests. Globals are on, and setup lives in `src/tests/setup.ts`.

- `pnpm test` / `pnpm test:watch` / `pnpm coverage`. All of them run with `TZ=UTC`, so date formatting is deterministic.
- Specs sit next to the file they test (`Foo.vue` → `Foo.spec.ts`) with `describe("<filename>")`.
- Use `renderSuspended` from `@nuxt/test-utils/runtime` for components. It's a drop-in replacement for Testing Library's `render` that also sets up Nuxt. Prefer `userEvent` for interactions, and avoid stubbing child components.
- Component specs should cover rendering with defaults, props, slots (and slot scope), emitted events, ARIA attributes, `v-model`s and interactions.
- **Coverage** (v8) leaves out `e2e/`, specs, `src/pages/`, `src/plugins/`, `src/server/plugins/`, `src/tests/` and stories. Keep this list in sync with `sonar-project.properties`, or SonarCloud reports different numbers. Pages are therefore covered mainly by E2E tests.
- Known noisy Vue warnings (`already provides property with key`, `<Suspense> is an experimental feature`) are filtered from the output.

`pnpm typecheck` (`nuxt typecheck`) and `pnpm style:check` (oxfmt and oxlint with zero warnings) belong to the same quality gate in CI.

## Storybook

`ui/` components also have stories (see [UI components and styling](../frontend/ui-components.md)). CI builds Storybook (`build:storybook`) to catch broken stories. There are no visual regression tests.

## E2E tests (Playwright)

Specs live in `frontend/e2e/` and use `baseURL http://localhost:3000/`. They need the **frontend dev server and the backend with the `e2e` profile** (fixtures from `backend/e2e-data`, see [Local development](../operations/local-development.md)). Against a staging proxy or a backend with other data they fail.

### Projects (`playwright.config.ts`)

| Project | Device | Notes |
| --- | --- | --- |
| `chromium` | Desktop Chrome | Clipboard permissions granted. The default for local runs |
| `firefox` | Desktop Firefox | |
| `webkit` | Desktop Safari | Defined, but not in the CI matrix |
| `mobile` | **Desktop Firefox** at 320×600 with touch | Only the project name makes a test "mobile" (`isMobileTest`) |
| `smoke-tests` | Desktop Chrome against `ris-portal-staging…` with basic auth from `STAGING_BASIC_AUTH_*` | `testDir: ./smoke-tests`. Runs after the staging deploy, not part of local verification |

Global settings: `fullyParallel`, 1 retry, `forbidOnly` in CI, full-page screenshots on failure, traces kept on the first failure.

### Fixtures (`e2e/utils/fixtures.ts`)

Import `test` and `expect` from `./utils/fixtures`, not from `@playwright/test`:

- `isMobileTest`: worker fixture, true when the project name is `mobile`. Tests use `test.skip(isMobileTest)` or `test.skip(!isMobileTest)` for desktop-only and mobile-only behavior. Mobile-only tests are skipped on chromium, so changes to small-screen UI or to test data can break them without a chromium run noticing. Run the `mobile` project (or an equivalent 320 px project) when you touch those areas.
- `privateFeaturesEnabled`: reads `NUXT_PUBLIC_PRIVATE_FEATURES_ENABLED`, so tests can branch on the feature flag. CI runs the whole matrix once with the flag off and once with it on.
- `expect.toHaveSelectedOptionText(locator, text)`: custom matcher for `<select>`.
- Other helpers: `e2e/utils/actionMenuHelper.ts`, `e2e/utils/skipLinks.ts`.

### Coverage by area

| Spec | Area |
| --- | --- |
| `suche`, `erweiterteSuche` | [Search UI](../frontend/search-ui.md) |
| `gesetze`, `normArticle`, `normVersions`, `normRisAbbreviation`, `translation`, `translationsList` | Norm and translation pages |
| `gerichtsentscheidungen`, `literaturnachweise`, `verwaltungsregelungen` | Other [document pages](../frontend/document-pages.md) |
| `errorPage` | Opens each document kind from the search results with its `.html` request stubbed to 404 (`page.route`) and expects the not-found page, which checks the fatal page errors after client-side navigation |
| `accessibility` | `@axe-core/playwright` (`AxeBuilder`) scans of a list of pages, which must have no violations |
| `skipLinks`, `robotsTxt`, `cookieEinstellungen`, `feedback`, static pages | Cross-cutting features |

Tests that serve a ticket are tagged with it, for example `{ tag: ["@RISDEV-12927"] }`, so you can select them with `--grep @RISDEV-…`.

### Running locally

```sh
cd frontend
NUXT_PUBLIC_PRIVATE_FEATURES_ENABLED=true pnpm exec playwright test --project chromium --grep "<name or @RISDEV-…>"
```

- Start the backend with `--spring.profiles.active=default,e2e` first, and wait until the importer has finished.
- Run the smallest useful selection. If a whole view changed, run that view's specs completely.
- Reports go to `playwright-report/`. In CI, reports, traces and the backend log are uploaded as artifacts (see [Build, CI and deployment](../operations/build-ci-and-deployment.md)).
- If many unrelated tests fail with data mismatches, the backend is probably not running with the E2E data.
