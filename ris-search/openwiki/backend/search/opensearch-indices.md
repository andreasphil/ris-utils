---
type: data-model
title: OpenSearch indices and schema
description: How the backend sets up OpenSearch. Covers index templates and the shared German analyzer component template applied at startup, dated physical indices behind per-kind aliases plus the cross-kind documents alias, field aliases for query codes, the manual zero-downtime index swap, and retries on OpenSearch calls.
tags: [backend, opensearch, schema, index-templates, analyzer, aliases, operations]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-08T12:57:25.389Z
sources:
  - id: openwiki-source-6e2282208997e96c7910f678
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/config/opensearch/OpensearchRetryConfiguration.java
  - id: openwiki-source-d4b46e714233610c55376872
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/config/opensearch/OpensearchSchemaSetup.java
  - id: openwiki-source-7353ce7fd22d14528cedf934
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/config/opensearch/RestClientConfig.java
  - id: openwiki-source-f3296d5c6890a560f62108a2
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/config/opensearch/RestClientConfigDev.java
  - id: openwiki-source-3202bac2e8a56d349113e758
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/models/opensearch/Literature.java
  - id: openwiki-source-3a26176b2d048dd25e519a1b
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/models/opensearch/SortableField.java
  - id: openwiki-source-b1697ef32dc92aa39c778fa2
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/service/StatisticsService.java
  - id: openwiki-source-b895ba72b0dfc628a20f2ed5
    resource: repo://backend/src/main/resources/openSearch/case_law_index_template.json
  - id: openwiki-source-20fa505727dbb95b4207fa79
    resource: repo://backend/src/main/resources/openSearch/german_analyzer_template.json
  - id: openwiki-source-c6bd56e3b1c24254c227eb93
    resource: repo://backend/src/main/resources/openSearch/literature_index_template.json
  - id: openwiki-source-bd4ab68398fb8c47f46d8562
    resource: repo://backend/src/main/resources/openSearch/norms_index_template.json
  - id: openwiki-source-fc0e281e9b8b8f4e55436527
    resource: repo://backend/src/main/resources/openSearch/README.md
  - id: openwiki-source-4ce583714d3c139eb05f7e64
    resource: repo://doc/adr/0031-prefix-opensearch-fields-by-document-kind.md
  - id: openwiki-source-3fffdcbda23c7b5c38cbad7d
    resource: repo://doc/readme/opensearch-index-swap.md
generated: { by: "claude-code", at: "2026-12-08T12:57:25.389Z" }
---

# OpenSearch indices and schema

OpenSearch is the only query store of the portal. Its contents can always be rebuilt from S3 (see [S3-to-OpenSearch index sync](../ingestion/index-sync-pipeline.md)), but its **schema** comes from this repository: JSON templates in `backend/src/main/resources/openSearch/` are applied every time the backend starts.

## Indices and aliases

| Alias (configurable, `opensearch.*-index-name`) | Physical index | Template | In `documents` alias |
| --- | --- | --- | --- |
| `norms` | `norms_<date>` | `norms_index_template.json` | yes |
| `articles` | `articles_<date>` | `article_norms_index_template.json` | no |
| `caselaws` | `caselaws_<date>` | `case_law_index_template.json` | yes |
| `literature` | `literature_<date>` | `literature_index_template.json` | yes |
| `administrative_directive` | `administrative_directive_<date>` | `administrative_directive_index_template.json` | yes |
| — | `ecli_crawler_document` | none in this repo | no |

The application always reads and writes through the **aliases**. `documents` (`opensearch.documents-alias-name`) points at the four searchable document indices at once, so one query can search all kinds (ADR 0006). This is used by the all-documents search, by [advanced search](advanced-search.md) and for statistics. Articles are left out on purpose: they are only searched to find article matches inside norm hits.

The `e2e` profile uses `*_e2e` names for norms, articles, case law, literature and the documents alias, so E2E data can live next to dev data. Administrative directives keep the default name in e2e.

## Startup schema setup

`RestClientConfig` (staging, uat, production, prototype) and `RestClientConfigDev` (dev, e2e, test) both call `OpensearchSchemaSetup.updateOpensearchSchema` when they create the client:

1. **Upsert templates.** `PUT /_component_template/german_analyzer_template` and `PUT /_index_template/<kind>_index_template` from the JSON files. Each index template matches `<kind>_*` and is `composed_of` the analyzer component, at priority 500. A missing template file is logged and skipped.
2. **Ensure an index per alias.** Among the existing indices whose name starts with the alias name, the lexicographically largest counts as the current one. If there is none, `<alias>_<today UTC>` is created, and the templates apply automatically because of the name prefix.
3. **Ensure aliases.** The kind alias is added to that index if it's missing, and the `documents` alias too where configured. Nothing is ever removed.

So template changes are picked up on startup **for new indices only**. Existing indices keep their mappings and analysis settings until they are rebuilt (see "Index swap" below). An `IOException` during setup fails startup with `IllegalStateException`.

## Analysis (`german_analyzer_template.json`)

- 3 shards and 1 replica for every document index.
- `custom_german_analyzer` (used for most text): standard tokenizer, then lowercase, `german_normalization` (ASCII folding), German stemmer, court-type synonyms (`AG, Amtsgericht`, `BAG, …`), and synonyms from the GOLEM thesaurus. Char filters map `§`/article characters and `€` to text.
- `custom_german_decompounding_analyzer` adds a dictionary decompounder, which splits German compound words.
- `custom_german_fingerprint_analyzer` handles article fingerprints such as `§ 7 BGB` (see [LDML to OpenSearch mapping](../ingestion/ldml-mapping.md)).
- Normalizers `normalized_keyword` (lowercase plus ASCII folding) and `norm_abbreviation_normalized_keyword`. As `openSearch/README.md` explains, keyword fields are indexed twice, as text for matching and as a normalized keyword for exact matches with a large boost. `Abcü/123` matches `abcue/123` but not `Abcü 123`.

The thesaurus synonyms are generated from a stakeholder-provided XML file with `scripts/synonymExtraction.sh` (xmlstarlet) and pasted into the template.

## Field aliases

Besides the real fields, the templates declare `"type": "alias"` fields. These are the short and German field codes that advanced-search users type: `AZ` → `file_numbers`, `DATUM`/`DAT` → decision or sort date, `KU` → `official_short_title`, `TP` → article `text`, `DOKUMENTNUMMER`, and so on. The case law template alone has about 200. The literature template now has more than 100, each in upper and lower case (`HAUPTTITEL`/`haupttitel`, `DNR`/`dnr`, `NORM`/`norm`, `VERF`/`verf`, …) plus single-letter shortcuts (`t` → `main_title`, `v` → `authors`, `n` → `norm_references`, `fu` → `dependent_references`). They cost nothing at index time and make up the public query vocabulary, so treat renaming or removing one as a breaking API change.

`DATUM` exists in every template and points at the kind's main date (decision date, first publication date, …). The sort code relies on it as the shared default date field.

The norms template excludes `article_texts`, `article_names` and `article_fingerprints` from `_source`. They can be searched but are never returned. It also has `standangabe` and `stand_der_dokumentarischen_bearbeitung` as German-analyzed text, filled from the work-level metadata.

Keyword subfields: fields that need exact matches or sorting carry a `keyword` subfield. In the literature template these are `document_number`, `main_title` and `documentary_title`, which simple search uses for its targeted boosts (see [Simple search](simple-search.md)).

## Sortable fields

Each entity in `models/opensearch/` declares the fields it can be sorted by as an enum implementing `SortableField` (for example `Literature.SortableFields` with `DATUM` and `DOCUMENT_NUMBER` → `document_number.keyword`). Only keyword and date fields belong there, because sorting on analyzed text fails in OpenSearch. The API sort parameters map their accepted names onto these enums, so a sort can only point at a field of the matching index.

## Field naming (ADR 0031)

Index fields still mix English and German, and no template uses a prefixed field yet. ADR 0031 decides that fields get German names with a prefix for the document kind: `r_` (Rechtsprechung), `n_` (Normen), `l_` (Literatur), `v_` (Verwaltungsvorschriften), for example `r_dokumenttyp`. Without the prefix, fields of the same name in different kinds would merge in the `documents` alias and share one mapping and boost. New fields follow the rule; existing fields are renamed index by index with a reindex (see below). The advanced-search codes such as `DATUM` or `NORM` stay unprefixed aliases; the ADR argues they cannot collide because advanced search queries one index at a time, although the all-kinds `/v1/document/lucene-search` endpoint does query the `documents` alias.

## Index swap (schema changes)

When a mapping or analyzer change must apply to existing data, follow `doc/readme/opensearch-index-swap.md` in the OpenSearch dev console of the target environment:

1. `PUT /<kind>_<NEW_DATE>` for each kind. The template applies by prefix.
2. `POST /_reindex?wait_for_completion=false` from the old dated index to the new one, and wait for it with `GET _cat/tasks?actions=*reindex`.
3. Compare `_count` of the old and new index.
4. Move the kind alias, and the `documents` alias, from old to new with `POST /_aliases` remove/add actions.
5. Check the portal, then `DELETE` the old indices.

The runbook spells this out for case law, literature and norms only. For articles and administrative directives you apply the same steps yourself (articles are not in `documents`).

Because startup always picks the lexicographically largest dated index, the new index has to sort after the old one, which a later date does. Startup adds missing aliases but never moves them away from the old index, so the alias switch stays a manual step.

## Repositories and retries

- Spring Data repositories in `repository/opensearch/` (`NormsRepository`, `CaseLawRepository`, `LiteratureRepository`, `AdministrativeDirectiveRepository`, `ArticlesRepository` with a custom implementation, `EcliCrawlerDocumentRepository`). The generic `DocumentRepository<T>` provides the sweep queries `deleteByIndexedAtBefore` and `deleteByIndexedAtIsNull`. `NormsRepository` adds `deleteByWorkEliAndIndexedAtBefore`.
- Both client configs (`RestClientConfig` and `RestClientConfigDev`) wrap every `OpenSearchRestTemplate.execute` call in a `RetryTemplate` (`OpensearchRetryConfiguration`): up to 2 retries with backoff of 1 s and then 2 s. Client errors (4xx) are not retried. `too_many_clauses` errors become `OpenSearchTermLimitExceeded` (400 for API clients). With `opensearch.authentication=enabled` the client uses TLS and basic auth.
- `StatisticsService` reads `_cat/aliases` and counts documents per configured alias. It first checks that every configured alias exists and fails early with `OpenSearchFetchException` ("Missing index aliases in Opensearch: …") if one is missing, for example while an index is being swapped. Only after that check does it fetch the counts, so a failure never returns partial counts or costs any count requests.

## Local OpenSearch

`docker compose up -d` in the repository root starts OpenSearch 2.11 (single node, security plugin off, 1 GB heap) on 9200 and Dashboards on 5601. To start over with a clean schema, delete the indices. The next backend start recreates them, and an import or the e2e importer fills them again.

## Tests

- Integration tests use `CustomOpensearchContainer` (Testcontainers) and the real templates, see `ContainersIntegrationBase`. Examples: `IndexAliasServiceIntegrationTest`, `NormsRepositoryIntegrationTest`, `ArticlesRepositoryCustomImplIntegrationTest`.
- `CaseLawIndexTemplateAliasesTest` checks the case law field aliases.
