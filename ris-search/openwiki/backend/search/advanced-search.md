---
type: component
title: Advanced (Lucene) search
description: How the /v1/document/lucene-search endpoints work. The query is checked locally with Lucene's QueryParser, passed unchanged to an OpenSearch query_string query on one index or the documents alias, and short field aliases from the index templates provide the field codes. Covers error mapping and article highlights for norms.
tags: [backend, search, lucene, opensearch, query-string, advanced-search]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-08T12:57:25.389Z
sources:
  - id: openwiki-source-17241ab92c20350d76277a20
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/config/ApiConfig.java
  - id: openwiki-source-6e2282208997e96c7910f678
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/config/opensearch/OpensearchRetryConfiguration.java
  - id: openwiki-source-8c449810c026a3462c4c5fef
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/controller/api/AdvancedSearchController.java
  - id: openwiki-source-3be082f9edd75f12c79eaafb
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/service/AdvancedSearchService.java
  - id: openwiki-source-b66fbe57137715dba3122d8d
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/utils/LuceneQueryTools.java
  - id: openwiki-source-f2f9ac21d3d6e4b0956ebb98
    resource: repo://backend/src/main/resources/openSearch/article_norms_index_template.json
  - id: openwiki-source-b895ba72b0dfc628a20f2ed5
    resource: repo://backend/src/main/resources/openSearch/case_law_index_template.json
  - id: openwiki-source-247173fdbf91c84ae06941b9
    resource: repo://frontend/src/composables/useAdvancedSearch.ts
  - id: openwiki-source-f9f613abd42ef94aaa9687a2
    resource: repo://frontend/src/utils/search/dataFields.ts
  - id: openwiki-source-d0421534ca776961a6a2b402
    resource: repo://frontend/src/utils/search/luceneSearch.ts
generated: { by: "claude-code", at: "2026-12-08T12:57:25.389Z" }
---

# Advanced (Lucene) search

The "Erweiterte Suche" lets expert users write Lucene query-string syntax (`AZ:"1 BvR 123/20" AND G:BVerfG`). It is much thinner than [simple search](simple-search.md): there is no term parsing, no field boosting and no filter model. The query goes to OpenSearch nearly as written.

## Endpoints

All live in `AdvancedSearchController` under `/v1/document/lucene-search`:

| Path | Searches | Entity |
| --- | --- | --- |
| `/v1/document/lucene-search` | the `documents` alias (all kinds) | `AbstractSearchEntity` |
| `…/legislation` | norms index | `Norm` |
| `…/rechtsprechung` | case law index | `CaseLawDocumentationUnit` |
| `…/literature` | literature index | `Literature` |
| `…/administrative-directive` | administrative directive index | `AdministrativeDirective` |

Each takes `query` (optional), the shared `PaginationParams` (`pageIndex`, `size`) and a kind-specific sort parameter.

## Request flow

1. **Local syntax check.** `LuceneQueryTools.validateLuceneQuery` parses the string with Lucene's `QueryParser` and `StandardAnalyzer`. A `ParseException` becomes a `CustomValidationException` with code `invalid_lucene_query` and parameter `query`, which the global handler returns as **422**. An empty query is allowed.
2. **Query.** `AdvancedSearchService.callOpenSearch` builds a native query with `DFS_QUERY_THEN_FETCH`, which computes term statistics across shards for more consistent scores. It uses `query_string(search)` if the string is not blank and `match_all` otherwise. Sorting comes from `SortParamsConverter.buildSort(sortParam)`: each kind's sort parameter maps its accepted sort names to sortable OpenSearch fields, and an empty or `default` sort means relevance, then date (see [Simple search](simple-search.md#sorting)).
3. **Highlighting.** The highlight fields are the same lists simple search uses (`CaseLawSimpleSearchType.HIGHLIGHTED_FIELDS` and so on). The all-documents search uses the union of all of them.
4. **Large fields excluded.** Norm searches exclude `NormSimpleSearchType.NORMS_FETCH_EXCLUDED_FIELDS` from `_source`, so full article text isn't sent back.
5. **Article highlights for norms.** For norm hits, `LuceneQueryTools.joinAllTermsWithOr` takes every term out of the query, keeping field prefixes and escaping special characters, and joins them with `OR`. `NormsService.populateNormSearchHitsWithArticleTextMatches` then runs this OR query against the articles index, so the result shows which articles of a law matched. If that rewrite fails, it is logged and the hits are returned without article matches.
6. **Response.** Results go through the same JSON-LD collection mappers as the other search endpoints (`DocumentResponseMapper`, `CaseLawSearchSchemaMapper`, …).

## Field codes are index aliases

The short field codes shown in the UI (`AZ`, `LS`, `G`, `TP`, `UP`, `KU`, …) are not translated in Java. They are **OpenSearch field aliases** declared in the index templates in `backend/src/main/resources/openSearch/`, for example:

```json
"AZ": { "type": "alias", "path": "file_numbers" }   // case_law_index_template.json
"TP": { "type": "alias", "path": "text" }           // article_norms_index_template.json
```

So `AZ:…` in a query resolves to `file_numbers` inside OpenSearch. To add a field code, add an alias to the template (see [OpenSearch indices and schema](opensearch-indices.md)) and, if the UI should offer it, an entry in `frontend/src/utils/search/dataFields.ts` (`queryableDataFields`).

## Errors from OpenSearch

Some invalid queries pass the local Lucene check and fail only in OpenSearch: an unknown field in a sort, syntax that OpenSearch's parser rejects, or a query that expands to too many clauses. The controller catches `UncategorizedElasticsearchException` and calls `LuceneQueryTools.checkForInvalidQuery`, which looks at the first suppressed exception's message:

- `No mapping found for [x] in order to sort on` → 422, code `invalid_sort_parameter`, parameter `sort`
- `parse_exception` → 422, code `invalid_lucene_query`
- anything else is rethrown and becomes a 500

Before that, the OpenSearch retry wrapper (`OpensearchRetryConfiguration`) does not retry client errors. It turns `too_many_clauses` and `too_many_nested_clauses` into `OpenSearchTermLimitExceeded`, which is returned as **400** `invalid_parameter` (see [Public REST API](../api/rest-api.md#error-format)).

## Frontend usage

`frontend/src/composables/useAdvancedSearch.ts` picks the endpoint per document kind (`getLuceneSearchPath`, case law maps to `…/lucene-search/rechtsprechung`). `buildLuceneQuery` wraps the user query and an optional date-filter clause in parentheses and joins them with `AND`. The request is only sent when the page calls `execute`. See [Search UI](../../frontend/search-ui.md).

## Tests

- `LuceneQueryToolsTest` and `CaseLawIndexTemplateAliasesTest` (checks the case law field aliases) in `backend/src/test`.
- `AdvancedSearchServiceIntegrationTest` and `AdvancedSearchControllerApiIntegrationTest` (Testcontainers OpenSearch with the real templates).
- `frontend/src/utils/search/luceneSearch.spec.ts`, `useAdvancedSearch.spec.ts`, and `e2e/erweiterteSuche.spec.ts`.
