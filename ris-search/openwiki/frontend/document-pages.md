---
type: workflow
title: Document detail pages
description: How the frontend renders one document. Covers norm routes (work redirect, expression, single article, abbreviation redirect), loading metadata plus server-rendered HTML, HTML parsing and link rewriting, case law, literature, administrative directive and translation pages, the tab/metadata/action-menu components, and the per-kind SEO composables.
tags: [frontend, nuxt, documents, norms, case-law, seo, html]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-08T12:57:25.389Z
sources:
  - id: openwiki-source-e5af539c3a0ac66edbed4f3e
    resource: repo://frontend/src/composables/useFetchNormContent.ts
  - id: openwiki-source-edf001cdde5c1d5e0dd9ab4e
    resource: repo://frontend/src/composables/useSeo.ts
  - id: openwiki-source-d93c635299e7be7b738de5a1
    resource: repo://frontend/src/pages/gerichtsentscheidungen/%5BdocumentNumber%5D.vue
  - id: openwiki-source-5473f8da3192539d78a9aad5
    resource: repo://frontend/src/pages/gesetze/eli/%5Bjurisdiction%5D/%5Bagent%5D/%5Byear%5D/%5BnaturalIdentifier%5D/%5BpointInTime%5D/%5Bversion%5D/%5Blanguage%5D/%5BeId%5D.vue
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
  - id: openwiki-source-6b089c08bd830fab3c22a47a
    resource: repo://frontend/src/utils/norm.ts
  - id: openwiki-source-845afac86de182d2624d4a97
    resource: repo://frontend/src/utils/zitierungen.ts
generated: { by: "claude-code", at: "2026-12-08T12:57:25.389Z" }
---

# Document detail pages

Every detail page follows the same pattern. It loads the **JSON-LD metadata** and the **HTML rendition** from the API, runs the HTML through the shared processing pipeline, which takes out the parts the layout needs (see [Frontend HTML processing pipeline](html-processing.md)), and renders everything with shared components from `components/documents/`. The backend does the actual LDML-to-HTML rendering with XSLT (see [Public REST API](../backend/api/rest-api.md#how-responses-are-built)). The frontend never transforms XML.

## Case law, literature, administrative directives

`pages/gerichtsentscheidungen/[documentNumber].vue`, `pages/literaturnachweise/[documentNumber].vue` and `pages/verwaltungsregelungen/[documentNumber].vue` are built the same way:

```ts
const [{ data: rechtsprechung, error: metadataError }, { data: html, error: contentError }] =
  await Promise.all([
    useRisBackend<Rechtsprechung>(`/v1/rechtsprechung/${documentNumber}`),
    useDocumentHtml(`/v1/rechtsprechung/${documentNumber}.html`),
  ]);
if (metadataError?.value) throw createPageError(metadataError.value);
if (contentError?.value) throw createPageError(contentError.value);
```

Literature loads from `/v1/literaturnachweise/{documentNumber}` (type `Literaturnachweis`, German field names) and administrative directives from `/v1/administrative-directive/{documentNumber}`. `createPageError` makes the error fatal, so the error page also shows after client-side navigation (see [Frontend application architecture](app-architecture.md#data-loading-convention)).

Then:

- `useDocumentHtml` returns processed data, not raw HTML: the `body` to render with `UiHtmlContent`, `isEmpty`, and `text.sections` (id and first `<h2>` of every `<section>`, for the table of contents) and `text.firstParagraph` (for SEO). Pages no longer parse HTML themselves.
- `isEmpty` decides whether the text tab is shown or `IncompleteDataMessage` appears.
- Literature distinguishes ULI and SLI by `literaturtyp` and shows different detail items (`getUliLiteratureDetailItems`, `getSliLiteratureDetailItems` in `utils/literature.ts`).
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
3. It processes the HTML (`processNormHtml`) and takes out the parts of the *Dokumentenkopf* that the layout places separately, using German names: `titel`, `amtlicheFussnoten`, `nichtamtlicheFussnoten`, `besondererHinweis` and `inhaltsuebersicht`. The rest of the Dokumentenkopf and the `akn-proprietary` block are removed, and what remains is the `body`. A transform puts consecutive `(+++ … +++)` blocks in the unofficial footnotes on separate lines. Emptiness is checked with a norm-specific rule.
4. **Link rewriting.** The backend emits cross-references relative to the API (`{subtype}/{eId}.html`). The `rewriteLinks` transform calls `rewriteNormLink` (`utils/norm.ts`), which turns those Einzelnorm links into portal article routes (`<current path>/<eId>`), keeps anchors as they are, and adds the `from` parameter to same-origin links so the back link still works. External links are left alone.

The **Vollzitat**, **Stand** (`standangabe`) and **Hinweis zum Stand** (`standDerDokumentarischenBearbeitung`) are not taken from the HTML. The details list shows them from the API metadata, which the backend fills from the work-level `metadaten.xml`. `Dokumentenkopf.vue` renders the title (falling back to the title from the metadata) and the official footnotes, which `DokumentenkopfFussnoten.vue` collapses when they are long (`text.amtlicheFussnotenLength`).

Leaving the page while the norm is loading cancels the request. Nuxt then resolves with status `idle`, and the page throws a non-fatal `createError` with an `AbortError` cause, which is not reported to Sentry. It must not be fatal, or the error page would appear on the page the user navigated to. Any other missing data throws a fatal page error with the HTTP status, or 500.

The page also loads the related information: the English translation link (if `/v1/translatedLegislation` knows the abbreviation), the list of versions (`useNormGesamtausgaben`, `GesamtausgabenList`), and version warnings (`VersionWarning`) when the shown expression is not the one currently in force. Components for this live in `components/documents/norms/`.

### Article page

`[eId].vue` loads the article HTML (`useFetchNormArticleContent`, which takes the `h2.einzelvorschrift` heading out as `ueberschrift`) and, in parallel, the article's versions (`useArtikelFassungen`, using `/v1/article/…`, whose Fassung HTML also goes through `processHtml`) and the valid versions of the norm. `ArticleVersionWarning` and `ArtikelFassungenList` show how this article changed over time. If any of these requests fails, the page throws a page error.

If the norm has a `fullCitation`, the article page shows it under the heading in a collapsed "Vollzitat" accordion, and as plain text when printing.

## Translations

`/translations` lists the English translations from `/v1/translatedLegislation`, and `/translations/{id}` shows one, loaded in parallel with a link to the German original (`useTranslationData`).

## SEO

Each kind has a composable (`useCaselawSeo`, `useNormSeo`, `useArticleSeo`, `useLiteratureSeo`, `useAdministrativeDirectiveSeo`, `useTranslationSeo`, `useSearchSeo`). Each builds a title and a description from the metadata and the parsed document, then calls `useSeo`, which sets `useSeoMeta` (title, description, Open Graph) and a canonical link to the current URL. Dynamic document routes are left out of the Nuxt sitemap. The backend's sitemaps cover them (see [Sitemaps, bulk exports, ECLI crawler and N-Lex](../backend/publishing/feeds-and-exports.md#seo-sitemaps)).

## Tests

- Unit tests next to each page, composable and component (`*.spec.ts`), for example `useFetchNormContent.spec.ts`, `useDocumentHtml.spec.ts`, `utils/html/*.spec.ts`, `components/documents/norms/Dokumentenkopf.spec.ts`.
- E2E: `gesetze.spec.ts`, `normArticle.spec.ts`, `normVersions.spec.ts`, `normRisAbbreviation.spec.ts`, `gerichtsentscheidungen.spec.ts`, `literaturnachweise.spec.ts`, `verwaltungsregelungen.spec.ts`, `translation*.spec.ts`, `errorPage.spec.ts`. They run against the backend's E2E data (see [Frontend and E2E testing](../testing/frontend-testing.md)).
