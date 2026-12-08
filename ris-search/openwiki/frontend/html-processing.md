---
type: architecture
title: Frontend HTML processing pipeline
description: How the Nuxt frontend turns backend-rendered document HTML and search snippets into safe, plain data. Covers processHtml and its stages, the per-use-case composables, the ProcessedHtml type and the HtmlContent component, sanitizing and allowlists (ADR 0030).
tags: [frontend, html, sanitizing, xss, ssr, nuxt, adr]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-08T12:57:25.389Z
sources:
  - id: openwiki-source-5bce948b2f1f360a85e52e47
    resource: repo://doc/adr/0030-html-processing-in-the-frontend.md
  - id: openwiki-source-7a6e8267d73c3e0eb7ce3cfd
    resource: repo://frontend/src/components/ui/Badge.vue
  - id: openwiki-source-c61dfd7c2b79727026de5af8
    resource: repo://frontend/src/components/ui/HtmlContent.vue
  - id: openwiki-source-c824fb61979c6ffdd104fb8f
    resource: repo://frontend/src/composables/useDocumentHtml.ts
  - id: openwiki-source-e5af539c3a0ac66edbed4f3e
    resource: repo://frontend/src/composables/useFetchNormContent.ts
  - id: openwiki-source-51e30a66e50a20e00e5f811c
    resource: repo://frontend/src/composables/useTranslationData.ts
  - id: openwiki-source-0ed1406829dfea85dd017d4f
    resource: repo://frontend/src/utils/html/extract.ts
  - id: openwiki-source-18f836753d27ac5bdf614638
    resource: repo://frontend/src/utils/html/parse.ts
  - id: openwiki-source-c407cd3a89182b56e6a77b0c
    resource: repo://frontend/src/utils/html/processHtml.ts
  - id: openwiki-source-d4e0e68793012ca04e413824
    resource: repo://frontend/src/utils/html/processSnippet.ts
generated: { by: "claude-code", at: "2026-12-08T12:57:25.389Z" }
---

# Frontend HTML processing pipeline

Document text reaches the frontend as HTML. The backend renders it from the LDML XML with XSLT (see [Public REST API](../backend/api/rest-api.md#how-responses-are-built)), and search results carry highlighted snippets with `<mark>`. ADR 0030 (`doc/adr/0030-html-processing-in-the-frontend.md`) replaced a set of ad hoc parsers and sanitizers with one pipeline, built in RISDEV-11107. The code lives in `frontend/src/utils/html/`.

The rule is: **every piece of backend HTML goes through `processHtml` or `processSnippet` before it is rendered, and it is rendered only through `UiHtmlContent`.** Components never parse or sanitize HTML themselves.

## Stages (`processHtml`)

`processHtml(html, options)` in `utils/html/processHtml.ts` does not depend on Nuxt, so it can be unit tested on its own. It runs these steps in order:

1. **Parse** into a `Document` with `parseDocument` (`parse.ts`): `DOMParser` in the browser, jsdom on the server. jsdom is imported dynamically only when `import.meta.server`, so it never ends up in the client bundle.
2. **Transform**: each function in `options.transforms` mutates the document, in order. A transform receives `options.context` for information it can't read from the document itself.
3. **Check emptiness** with `options.isEmpty`, or by default `isDocumentEmpty`: a body with no elements and no text, or with only a single `<h1>`, counts as empty. This runs after the transforms and before extraction, so it sees the whole document.
4. **Extract**: `options.extract(document)` returns `parts` (HTML fragments the layout places separately) and `text` (plain strings, numbers or section lists). Extracting parts **removes them from the DOM**, so the body doesn't contain them twice. Text has to be read first when it comes from elements that are taken out afterwards.
5. **Serialize** what remains of `document.body` as the body.
6. **Sanitize** the body and every part with `sanitize-html` and `options.allowlist`.

The result is plain, serializable data: `{ body, parts, text, isEmpty }`. `text` is never sanitized and must not be rendered as HTML.

### Helpers

- `extract.ts`: `takeElements(document, selector, { innerHtml? })` removes all matches and returns their HTML concatenated in document order. A match nested inside another match counts as part of the outer one. `getText` reads the trimmed text of matches without changing the document. `getSections(document, "section")` lists `{ id, title }` per section, with the first `<h2>` as title, for tables of contents. By convention `take…` mutates and `get…` only reads.
- `transforms.ts`: `rewriteLinks(rewrite)` rewrites (or removes, on `null`) the `href` of every link. `insertLineBreaksBetweenBracketedBlocks(selector)` puts consecutive `(+++ … +++)` notes on separate lines with a `<br>`.

## Use cases

Each use case has a composable that fetches the HTML and processes it, usually inside `useAsyncData` with `server: true, lazy: false` (the article versions list is the exception: it fetches each version on demand and caches the result). The work happens once, on the server for the first page load or on the client after navigation, and only the processed data is sent in the Nuxt payload. The client does not parse the document again during hydration.

| Composable | Used by | Transforms | Extracted |
| --- | --- | --- | --- |
| `useDocumentHtml(url)` | Case law, literature, administrative directive pages | none | `text.sections`, `text.firstParagraph` |
| `useFetchNormContent(eli, { rewriteLink })` | Norm expression page | `rewriteLinks` (Einzelnorm links → portal routes, `from` kept), line breaks in unofficial footnotes | Dokumentenkopf parts `titel`, `amtlicheFussnoten`, `nichtamtlicheFussnoten`, `besondererHinweis`, `inhaltsuebersicht`; `text.amtlicheFussnotenLength`. Also removes the rest of the Dokumentenkopf and `akn-proprietary` |
| `useFetchNormArticleContent(eli, eId)` | Single article page | none | part `ueberschrift`; `text.headline`, `text.firstParagraph` |
| `useArtikelFassungen()` | Article versions list | none | body only; fetched on demand and cached per version |
| `useTranslationData(id)` | English translation page | none | body only |

Part names use German domain terms, following ADR 0024. How the pages use the results is described in [Document detail pages](document-pages.md). The composables follow one structure: the fetch inline in `useAsyncData`, and unexported `process…Html` and `extract…Parts` helpers next to it. Copy that when adding a use case.

## Snippets (`processSnippet`)

Short HTML, such as search highlights, needs sanitizing but no DOM work. `processSnippet(html, allowlist)` only runs `sanitize-html` and returns `ProcessedHtml`. There are two allowlists:

- `SEARCH_SNIPPET_ALLOWLIST`: `b`, `i`, `mark`, no attributes. Used for highlighted titles, text matches and article names in search results (`utils/search/searchResults.ts`, `useSearchResultSections`, `NormSearchResult.vue`).
- `HIGHLIGHT_ONLY_ALLOWLIST`: only `mark`. Used by `UiBadge` labels.

`snippetToText` removes all tags and keeps the text, for example to compare a highlight with a plain value in `CaselawSearchResult.vue`. See [Search UI](search-ui.md).

## Rendering: `ProcessedHtml` and `UiHtmlContent`

`ProcessedHtml` is a branded string type. Only `processHtml` and `processSnippet` produce it, so the type checker refuses raw strings wherever processed HTML is expected. `components/ui/HtmlContent.vue` (auto-imported as `UiHtmlContent`) is the only place that sets `innerHTML`. Its `html` prop takes `ProcessedHtml`, and `as` picks the tag (default `div`). It uses a render function instead of `<component :is>` with `v-html`, which avoids SSR issues and an extra wrapper element. Other components that show HTML, such as `DetailsList` entries of type `html`, also type their input as `ProcessedHtml`. No component uses `v-html` directly.

## Sanitizing status

`allowlist` is required. A use case can opt out only by passing `DANGEROUSLY_SKIP_SANITIZATION`, so skipping is always explicit and searchable. Right now:

- snippets are sanitized;
- all document use cases (`useDocumentHtml`, both norm composables, Fassungen, translations) still pass `DANGEROUSLY_SKIP_SANITIZATION` with a `TODO … (RISDEV-11107)`. The backend HTML is trusted as before.

ADR 0030 explains why: the documents contain many elements and attributes that the styling depends on, so the allowlists can't be guessed and have to be worked out per use case. Once one is known, turning sanitizing on is a one-line change in the composable. After that the allowlist needs maintenance: when the backend adds an element or attribute the styling needs, it must be added, or the styling breaks.

## Tests

- `utils/html/*.spec.ts` cover parsing, emptiness, extraction (including nested matches), transforms, sanitizing and the skip option.
- `composables/useDocumentHtml.spec.ts`, `useFetchNormContent.spec.ts` and the other composable specs test each use case's extraction against sample HTML.
- `components/ui/HtmlContent.spec.ts` and `HtmlContent.stories.ts` cover rendering. See [Frontend and E2E testing](../testing/frontend-testing.md).
