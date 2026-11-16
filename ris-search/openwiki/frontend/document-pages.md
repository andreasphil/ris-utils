---
type: workflow
title: Document detail pages
description: How the frontend renders one document. Covers norm routes (work redirect, expression, single article, abbreviation redirect), loading metadata plus server-rendered HTML, HTML parsing and link rewriting, case law, literature, administrative directive and translation pages, the tab/metadata/action-menu components, and the per-kind SEO composables.
tags: [frontend, nuxt, documents, norms, case-law, seo, html]
verified:
  - by: openwiki/0.9.0
    at: 2026-11-16T12:00:25.961Z
sources:
  - id: openwiki-source-e5af539c3a0ac66edbed4f3e
    resource: repo://frontend/src/composables/useFetchNormContent.ts
  - id: openwiki-source-edf001cdde5c1d5e0dd9ab4e
    resource: repo://frontend/src/composables/useSeo.ts
  - id: openwiki-source-d93c635299e7be7b738de5a1
    resource: repo://frontend/src/pages/gerichtsentscheidungen/%5BdocumentNumber%5D.vue
  - id: openwiki-source-0325491b9fb3e8b40935e7b3
    resource: repo://frontend/src/pages/gesetze/eli/%5Bjurisdiction%5D/%5Bagent%5D/%5Byear%5D/%5BnaturalIdentifier%5D/%5BpointInTime%5D/%5Bversion%5D/%5Blanguage%5D/index.vue
  - id: openwiki-source-c7835437328390169fb2c950
    resource: repo://frontend/src/pages/gesetze/eli/%5Bjurisdiction%5D/%5Bagent%5D/%5Byear%5D/%5BnaturalIdentifier%5D/index.vue
  - id: openwiki-source-be7741f7b2399213436b1a08
    resource: repo://frontend/src/pages/literaturnachweise/%5BdocumentNumber%5D.vue
  - id: openwiki-source-6f0f267f88809b2b771db942
    resource: repo://frontend/src/pages/verwaltungsregelungen/%5BdocumentNumber%5D.vue
  - id: openwiki-source-e25f66f3ce808c353bcff082
    resource: repo://frontend/src/utils/documentLink.ts
  - id: openwiki-source-1e3c0bf2f7f775dd746b8c16
    resource: repo://frontend/src/utils/htmlParser.ts
  - id: openwiki-source-6b089c08bd830fab3c22a47a
    resource: repo://frontend/src/utils/norm.ts
  - id: openwiki-source-845afac86de182d2624d4a97
    resource: repo://frontend/src/utils/zitierungen.ts
generated: { by: "claude-code", at: "2026-11-16T12:00:25.961Z" }
---

# Document detail pages

Every detail page follows the same pattern. It loads the **JSON-LD metadata** and the **HTML rendition** from the API, parses the HTML into a DOM, takes out the parts the layout needs, and renders everything with shared components from `components/documents/`. The backend does the actual LDML-to-HTML rendering with XSLT (see [Public REST API](../backend/api/rest-api.md#how-responses-are-built)). The frontend never transforms XML.

## Case law, literature, administrative directives

`pages/gerichtsentscheidungen/[documentNumber].vue`, `pages/literaturnachweise/[documentNumber].vue` and `pages/verwaltungsregelungen/[documentNumber].vue` are built the same way:

```ts
const [{ data: meta, error: metadataError }, { data: html, error: contentError }] =
  await Promise.all([
    useRisBackend<Rechtsprechung>(`/v1/rechtsprechung/${documentNumber}`),
    useRisBackend<string>(`/v1/rechtsprechung/${documentNumber}.html`, {
      headers: { Accept: "text/html" },
    }),
  ]);
if (metadataError?.value) throw createError(metadataError.value);
if (contentError?.value) throw createError(contentError.value);
```

Then:

- `parseDocument(html)` (`utils/htmlParser.ts`) returns a `Document`. It uses `DOMParser` in the browser and jsdom during SSR, and wraps HTML fragments in a `<div>` first.
- Helpers in `utils/caseLaw.ts`, `utils/literature.ts` and `utils/administrativeDirective.ts` pull sections and the table of contents out of the DOM. `isDocumentEmpty` decides whether `IncompleteDataMessage` is shown.
- `TabsLayout` shows the document text, a details tab (`DetailsList`, `Metadata`) and, for case law, *Zitierungen*. The citations tab only appears when `usePrivateFeaturesFlag()` is set.
- **Zitierungen come from the API metadata, not the HTML.** `getZitierungen(rechtsprechung, from)` (`utils/zitierungen.ts`) reads the `zitierungen…` lists of the case law response and builds three groups: active case law citations, passive case law citations, and passive literature (SLI first, then ULI). Each entry is formatted by type:
  - case law: `<Art> <Gerichtstyp> <Gerichtsort>, <Datum> — <Aktenzeichen>`
  - ULI: `<Autor>; <Periodikum-Abkürzung> (<Periodikum-Titel>) <Zitatstelle>`
  - SLI: `<Autor>; <Titel> <Veröffentlichungsjahr>`

  Blank parts are skipped. `toDocumentLink` (`utils/documentLink.ts`) links an entry to `/gerichtsentscheidungen/…` or `/literaturnachweise/…` when it has a document number, passing `from` on. Entries without one are shown as plain text.
- The action menu (`components/documents/actionMenu/*ActionMenu.vue`) puts together per-kind actions from the item composables in `composables/useActionMenuItem/`: copy URL, print, PDF, XML download, and navigate or command items. The case law menu, for example, offers copy URL, PDF, print and XML.
- `useSearchBackLink` builds the "back to results" link from the `from` query parameter.

These pages use `layout: false` and choose the `document` layout themselves. They also declare skip links (`#main`, `#content`, `#footer`).

## Norms (legislation)

Norm routes follow the ELI levels (see [Document kinds and identifiers](../concepts/document-kinds-and-identifiers.md#legislation-and-frbreli)):

| Route | Behavior |
| --- | --- |
| `/gesetze/{risAbbreviation}` | Middleware `normsRisAbbreviationRedirect` searches `/v1/legislation?risAbbreviation=…&mostRelevantOn=<today in Germany>`. With **exactly one** hit it redirects to that expression, otherwise 404 |
| `/gesetze/eli/{jurisdiction}/{agent}/{year}/{naturalIdentifier}` (work) | Loads `/v1/legislation/work-example/eli/…` and replaces the route with the most relevant expression: the first one `InForce`, else one chosen by date relative to today. No expressions means 404 |
| `/gesetze/eli/…/{pointInTime}/{version}/{language}` (expression) | The main norm page. Also reachable under the alias `/eli/…` |
| `/gesetze/eli/…/{language}/{eId}` | A single article (Einzelnorm) with its versions |

### Expression page

`useFetchNormContent(expressionEli, { rewriteLink })` runs as a single `useAsyncData`, server-side and not lazy:

1. `GET /v1/legislation/eli/{expressionEli}`, the metadata.
2. From `metadata.encoding`, it picks the `text/html` entry's `contentUrl` and fetches the rendered manifestation. A missing `contentUrl` is an error.
3. It parses the HTML and extracts the parts the layout places separately: heading, official and unofficial footnotes, the official table of contents, the preface note, *Standangaben*, and the body. The *Vollzitat* is not taken from the HTML: the page shows `metadata.fullCitation` from the API. It also notes whether the body is empty.
4. **Link rewriting.** The backend emits cross-references relative to the API (`{subtype}/{eId}.html`). The page's `rewriteLink` turns those Einzelnorm links into portal article routes (`<current path>/<eId>`), keeps anchors as they are, and adds the `from` parameter to same-origin links so the back link still works. External links are left alone.

Leaving the page while the norm is loading cancels the request. Nuxt then resolves with status `idle`, and the page throws an `AbortError`, which is not reported to Sentry. Any other missing data throws the HTTP status, or 500.

The page also loads the related information: the English translation link (if `/v1/translatedLegislation` knows the abbreviation), the list of versions (`useNormGesamtausgaben`, `GesamtausgabenList`), and version warnings (`VersionWarning`) when the shown expression is not the one currently in force. Components for this live in `components/documents/norms/`.

### Article page

`[eId].vue` loads the article HTML (`useFetchNormArticleContent`) and, in parallel, the article's versions (`useArtikelFassungen`, using `/v1/article/…`) and the valid versions of the norm. `ArticleVersionWarning` and `ArtikelFassungenList` show how this article changed over time. If any of these requests fails, the page throws.

## Translations

`/translations` lists the English translations from `/v1/translatedLegislation`, and `/translations/{id}` shows one, loaded in parallel with a link to the German original (`useTranslationData`).

## SEO

Each kind has a composable (`useCaselawSeo`, `useNormSeo`, `useArticleSeo`, `useLiteratureSeo`, `useAdministrativeDirectiveSeo`, `useTranslationSeo`, `useSearchSeo`). Each builds a title and a description from the metadata and the parsed document, then calls `useSeo`, which sets `useSeoMeta` (title, description, Open Graph) and a canonical link to the current URL. Dynamic document routes are left out of the Nuxt sitemap. The backend's sitemaps cover them (see [Sitemaps, bulk exports, ECLI crawler and N-Lex](../backend/publishing/feeds-and-exports.md#seo-sitemaps)).

## Tests

- Unit tests next to each page, composable and component (`*.spec.ts`), for example `useFetchNormContent.spec.ts`, `htmlParser.spec.ts`, `components/documents/**/*.spec.ts`.
- E2E: `gesetze.spec.ts`, `normArticle.spec.ts`, `normVersions.spec.ts`, `normRisAbbreviation.spec.ts`, `gerichtsentscheidungen.spec.ts`, `literaturnachweise.spec.ts`, `verwaltungsregelungen.spec.ts`, `translation*.spec.ts`. They run against the backend's E2E data (see [Frontend and E2E testing](../testing/frontend-testing.md)).
