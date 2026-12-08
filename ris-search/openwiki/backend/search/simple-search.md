---
type: component
title: Simple search
description: How the portal's main search turns a free-text term into an OpenSearch query. Quoted and unquoted parts are split, tokens come from the index's own German analyzer, every token must match some field (AND), field boosts and exact-match boosts come from each SimpleSearchType, plus kind-specific filters, date filters, highlighting, norm article matches and sorting.
tags: [backend, search, opensearch, ranking, highlighting, filters]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-08T12:57:25.389Z
sources:
  - id: openwiki-source-2f00813f592232b2332dc9de
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/mapper/SortParamsConverter.java
  - id: openwiki-source-b9c99eb6eddc8bc8919ce948
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/models/api/parameters/CaseLawSortParam.java
  - id: openwiki-source-6409a3b5cd95a1fc8ad1452f
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/models/api/parameters/SortParam.java
  - id: openwiki-source-920b7e0ce223223fc38a8bb2
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/service/AllDocumentsService.java
  - id: openwiki-source-2a87fbf0f110510ca36671c4
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/service/CaseLawService.java
  - id: openwiki-source-d8445cabe44fbc1b1bc93e4d
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/service/CaseLawSimpleSearchType.java
  - id: openwiki-source-0516ff514f2f4166d55edd48
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/service/LiteratureSimpleSearchType.java
  - id: openwiki-source-fc71338885d42bea5d18d3d3
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/service/NormSimpleSearchType.java
  - id: openwiki-source-bf4645eb8d55ae79dbef58b7
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/service/NormsService.java
  - id: openwiki-source-de888ccf457fba7f01d457fb
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/service/SearchTermParser.java
  - id: openwiki-source-56124cf8e777585d77a71f6f
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/service/SimpleSearchQueryBuilder.java
  - id: openwiki-source-be512b3ec7c456b475c35ca5
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/utils/RisHighlightBuilder.java
generated: { by: "claude-code", at: "2026-12-08T12:57:25.389Z" }
---

# Simple search

Simple search runs behind the portal's search box (`/suche`) and the API's search endpoints (`GET /v1/document`, `GET /v1/legislation`, `GET /v1/rechtsprechung`, `GET /v1/literaturnachweise` and the older `GET /v1/literature`, `GET /v1/administrative-directive`). Every one of them builds its query with **`SimpleSearchQueryBuilder`**. Only the list of `SimpleSearchType`s and the target index differ:

| Endpoint | Service | Search types | Index |
| --- | --- | --- | --- |
| `/v1/document` | `AllDocumentsService` | Norm, CaseLaw, Literature, AdministrativeDirective | `documents` alias |
| `/v1/legislation` | `NormsService` | Norm (with `NormsSearchParams`) | norms |
| `/v1/rechtsprechung` | `CaseLawService` | CaseLaw (with `CaseLawSearchParams`) | caselaws |
| `/v1/literaturnachweise` (and `/v1/literature`), `/v1/administrative-directive` | `LiteratureService`, `AdministrativeDirectiveService` | the matching type | own index |

For the Lucene query-string variant, see [Advanced (Lucene) search](advanced-search.md).

## Step 1: parse the search term (`SearchTermParser`)

1. **Balance quotes.** If the term has an odd number of `"`, the last one is replaced by a space.
2. **Split** on `"`. The even-numbered parts are unquoted text and the odd-numbered parts are quoted phrases.
3. **Tokenize the unquoted text with OpenSearch's own analyzer.** The parser calls the `_analyze` API with `custom_german_analyzer` on the norms index. Every index has an identical copy of the analyzer (see [OpenSearch indices and schema](opensearch-indices.md)), so tokens are lowercased, folded, stemmed and synonym-expanded exactly as they are at index time.

The result is `ParsedSearchTerm(original, unquotedTokens, quotedSearchPhrases)`. Every simple search with a term therefore costs one extra round trip to OpenSearch for analysis. If that call fails with an `IOException`, the search returns 500.

## Step 2: build the bool query (`SimpleSearchQueryBuilder.buildQuery`)

```
bool
├─ must    one multi_match per unquoted token     (best_fields, operator AND, zero_terms_query ALL)
├─ must    one multi_match per quoted phrase      (phrase)
├─ must / filter   kind-specific filters          (SimpleSearchType.addExtraLogic)
├─ filter  date range on DATUM                    (dateFrom / dateTo)
└─ should  exact-match "targeted" queries         (SimpleSearchType.getTargetedSearchQueries)
```

- **AND semantics.** Every token and every phrase has to match in *at least one* field, though not all in the same field. This is the only filtering logic for the search term itself. `zero_terms_query: ALL` makes sure that a token the analyzer removes completely, such as a stop word, doesn't empty the result.
- **Field boosts.** The `multi_match` fields come from every type's `getBoosts()`. Boosts are given as a rank: `convertOrderingToBoost(1..9)` maps rank 1 to 5.0, rank 2 to 1.8, and so on down to 1.1. Fields without a rank get 1.0. For case law, for example, the guiding principle (rank 2) counts more than headline, tenor and title line (rank 3), which count more than grounds (rank 4), and so on. Literature was tuned the same way: main title and authors (rank 2) lead, then documentary title, editors, originators and short report (rank 3), then outline, short titles, title additions and both kinds of Fundstellen (rank 4), down to collaborators (rank 9). Schlagworte, Sachgebiete, Titelaspekte and years of publication stay at 1.0.
- **Targeted queries.** These `should` clauses only add score. They match the raw term against normalized keyword fields with a large boost, so an exact identifier wins:
  - case law: CELEX, document number, ECLI and file number with boost 10. Deviating file numbers and ECLIs with boost 8.
  - norms: work and expression ELI, official title, short title and abbreviation with boost 10. Also article fingerprints (`§ 7 BGB`) with boost 10.
  - literature: one `multi_match` with boost 10 over the keyword subfields of document number, main title and documentary title.
- **Kind-specific filters (`addExtraLogic`)**, for example:
  - case law: `ecli`, `fileNumber`, `court` (matched against the court keyword and court type), `legalEffect`, an exact `type` on `document_type.keyword`, and `typeGroup` (`urteil`, `beschluss` or `OTHER` = neither). Subtypes such as *Teilurteil* match their group.
  - norms: `eli`, `abbreviation`, `risAbbreviation`, temporal coverage, and **`mostRelevantOn`**: only the norm expression whose time-relevance window contains that date matches. Documents that are not norms always pass this clause, so the filter also works on the `documents` alias.
- **Date filter.** `dateFrom`/`dateTo` are applied as a filter on the `DATUM` field alias, which every index maps to its main date.
- `DFS_QUERY_THEN_FETCH` computes term statistics across shards before scoring.

## Step 3: what comes back

- **Excluded fields.** Each type lists long text fields that are left out of `_source` (case law: facts, grounds, tenor, …). Search results carry metadata and highlights, not full texts.
- **Highlighting.** `RisHighlightBuilder.baseHighlighter()` returns one fragment of up to 320 characters per field, wrapped in `<mark>…</mark>`. The highlighted fields are the union of all types' fields, deduplicated by name. Identifier fields such as ECLI and file numbers use `noMatchSize(0)`, so they only appear when they actually matched. The headline is highlighted whole (`numOfFragments(0)`).
- **Article matches for norms.** After the main search, `NormsService.populateNormSearchHitsWithArticleTextMatches` runs a second query on the articles index for the norm hits' expression ELIs. It takes the top three articles per norm and adds them to each norm hit as inner hits. That way a law can show *which* paragraphs matched.
- **Pagination** comes from `PaginationParams` (`pageIndex`, `size`, default 100 for the API). `PageUtils.unwrapSearchHits` produces the page.

## Sorting

Each endpoint takes a kind-specific sort parameter (`CaseLawSortParam`, `NormsSortParam`, `LiteratureSortParam`, `AdministrativeDirectiveSortParam`, `UniversalSortParam` for all documents). They implement the `SortParam` interface: besides the raw `sort` value, `sortField(name)` maps each accepted public name to a `SortableField` enum value of the matching OpenSearch entity (see [OpenSearch indices and schema](opensearch-indices.md#sortable-fields)). Case law, for example, accepts `date`/`DATUM`, `courtName` and `documentNumber`. A `@Pattern` on `sort` rejects other values before the query runs. Because the mapping lives in each parameter class, the same public name can point at different fields per kind, and a German public name can be added next to the English one.

`SortParamsConverter.buildSort(sortParam)` then builds the Spring `Sort`:

- Empty or `default`: by `_score` descending, then `DATUM` descending, nulls last.
- `name` or `-name`: the mapped field ascending or descending, nulls last, then `_score`.
- A name the parameter doesn't know throws `IllegalArgumentException`.

## Related lookups

- `GET /v1/rechtsprechung/courts` runs a terms aggregation on courts (optionally with a prefix) and returns each key with its count and a human-readable label. `CourtNameAbbreviationExpander` expands abbreviations such as `BGH` into full court names. The frontend's court filter loads this on demand.
- Very broad queries can exceed OpenSearch's clause limit. They are reported as 400 `invalid_parameter` (see [Public REST API](../api/rest-api.md#error-format)).

## Changing ranking or fields

- Field weights and filters: edit the matching `*SimpleSearchType`. Keep filtering in `addExtraLogic` and in the `must` clauses of the builder. Use `should` (targeted queries) only for ranking.
- A new searchable field also needs a mapping in the index template, and a highlight entry if it should be shown.
- Ranking changes are checked by `SimpleSearchServiceIntegrationTest`, `TargetedSearchIntegrationTest`, `HighlightedSearchIntegrationTest` and `SearchTermParserIntegrationTest` (Testcontainers), plus the `dataTest` suite, which runs search expectations against a running backend (see [Backend testing](../../testing/backend-testing.md)).
