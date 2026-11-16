---
type: component
title: LDML to OpenSearch mapping
description: How LegalDocML XML for each document kind is turned into OpenSearch entities. Case law, literature (ULI/SLI) and administrative directives are unmarshalled with JAXB, norms are parsed with XPath. Also covers which validation failures skip a document and which drop a whole norm work.
tags: [backend, ldml, legaldocml, mapping, jaxb, xpath, indexing]
verified:
  - by: openwiki/0.9.0
    at: 2026-11-16T12:00:25.961Z
sources:
  - id: openwiki-source-9b25bf72469a931b8a2bb243
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/mapper/CaseLawLdmlToOpenSearchMapper.java
  - id: openwiki-source-b6ffc0530d9315570f03cf7d
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/mapper/NormLdmlToOpenSearchMapper.java
  - id: openwiki-source-86fc8dedd6fc27551d1cee7e
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/mapper/NormWorkMetadataMapper.java
  - id: openwiki-source-168030e7ab7149da84e6f25e
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/models/ldml/literature/LiteratureType.java
  - id: openwiki-source-d6c5933cba789cc14e20bf21
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/models/opensearch/Article.java
  - id: openwiki-source-b5908685e64c89b653235b27
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/models/opensearch/CaseLawDocumentationUnit.java
  - id: openwiki-source-1ece0b172977dd69a4b20b7d
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/models/opensearch/Norm.java
  - id: openwiki-source-3dd03558a31bea402d9f329c
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/service/IndexCaselawService.java
  - id: openwiki-source-0d8e8e120fa93093fab088b6
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/service/IndexLiteratureService.java
  - id: openwiki-source-46b05a199a0ea89edb4757d7
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/service/IndexNormsService.java
  - id: openwiki-source-3ed94f5322e7d3b81332af06
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/utils/MappingUtils.java
generated: { by: "claude-code", at: "2026-11-16T12:00:25.961Z" }
---

# LDML to OpenSearch mapping

Every document kind is delivered as LegalDocML.de (LDML) XML. During an import (see [S3-to-OpenSearch index sync](index-sync-pipeline.md)) each file is mapped into a Spring Data OpenSearch entity in `models/opensearch/`. Each entity class is bound to its index through `@Document(indexName = "#{@configurations.get…IndexName()}")`, so the profile-specific index names from `application*.yaml` decide where it is stored.

| Kind | Index service | Mapper | Parsing | Entity |
| --- | --- | --- | --- | --- |
| Case law | `IndexCaselawService` | `CaseLawLdmlToOpenSearchMapper` | JAXB (MOXy) into `models/ldml/caselaw` | `CaseLawDocumentationUnit` |
| Literature, ULI | `IndexLiteratureService` | `LiteratureLdmlToOpenSearchMapper` | JAXB into `models/ldml/literature/uli` | `Literature` |
| Literature, SLI | `IndexLiteratureService` | `SliLiteratureLdmlToOpenSearchMapper` | JAXB into `models/ldml/literature/sli` | `Literature` |
| Administrative directive | `IndexAdministrativeDirectiveService` | `AdministrativeDirectiveLdmlToOpenSearchMapper` | JAXB into `models/ldml/directive` | `AdministrativeDirective` |
| Norm | `IndexNormsService` | `NormLdmlToOpenSearchMapper` | DOM + XPath (`utils/XmlDocument`) | `Norm` with nested `Article`s, stored in two indices |

## Shared behavior

- **Every entity gets an `indexedAt` timestamp.** The full-reindex sweep depends on it.
- **Errors skip one document.** The mappers wrap JAXB problems (`DescriptorException`, `DataBindingException`) and their own `ValidationException`s in `OpenSearchMapperException`. The index services catch it, log `unable to parse file …` and return `Optional.empty()`. The rest of the batch continues, and the skipped file stays out of the index until a corrected version arrives. A full reindex then deletes any older copy of it, because that copy is not rewritten.
- **Rich text becomes plain search text.** Case law text fields (headline, headnotes, tenor, case facts, grounds, …) go through `MappingUtils.sanitizeHtmlFromString`: Jsoup parses the HTML, removes Randnummer labels (`hcontainer[name=randnummer] > num`) and keeps only the text. The index holds searchable plain text, and the formatted HTML for display is rendered from the original XML at request time (see [Public REST API](../api/rest-api.md)).
- **German domain names.** Entity fields often keep German terms from the LDML `ris:` metadata (`abweichendeAktenzeichen`, `sachgebiete`, `normenkette`, `Zitierungen`). See ADR 0024 and [Document kinds and identifiers](../../concepts/document-kinds-and-identifiers.md).

## Case law

`CaseLawLdmlToOpenSearchMapper.fromString` unmarshals into `CaseLawLdml`, validates it, and builds a `CaseLawDocumentationUnit` from:

- **FRBR work identification**: the unique ID, which is both `id` and `documentNumber`, plus the ECLI, CELEX, decision date and file number aliases.
- **`ris:` proprietary metadata**: court (type, location, jurisdiction, judicial body), document type, keywords, legal effect, and many lists that are only filled for some courts (Berufsbilder, Tarifverträge, Streitjahre, Regionen, …).
- **Judgment body sections**: guiding principle, outline, tenor, facts, grounds and dissenting opinion.
- **Implicit references**: previous and ensuing decisions (`vorgehende`/`nachgehende Entscheidungen`), plus active and passive citations (`Aktiv-/Passivzitierung`) to case law, independent and dependent literature, and administrative directives.
- **Unindexed data**: `CaseLawUnindexedMapper` collects metadata that is stored for display but not mapped for search.

`IndexCaselawService` derives the ID for deletions from the file name.

## Literature: ULI vs SLI

Literature comes in two LDML shapes. `LiteratureType.getByDocumentNumber` decides which by looking at characters 3–4 of the document number (file name): `LU` means *unselbständige Literatur* (ULI, for example journal articles), `LS` means *selbständige Literatur* (SLI, for example books). Any other value is logged as an unknown type and skipped. Both mappers produce the same `Literature` entity. They require a document number, years of publication and at least one document type.

## Administrative directives

`AdministrativeDirectiveLdmlToOpenSearchMapper.map` requires a document number and non-null field-of-law values. If either is missing, the document is rejected with a `ValidationException`, which is wrapped in an `OpenSearchMapperException` and skipped.

## Norms

Norms are mapped differently, because one legal work spans several files and versions:

1. `IndexNormsService.getNormFromS3` picks, for each **expression**, the newest manifestation file whose subtype starts with `regelungstext-` and whose format is `xml`. "Newest" means the largest `pointInTimeManifestation`. Attachments (other XML files of the same expression) are loaded with it.
2. `NormLdmlToOpenSearchMapper.parseNorm` reads it with XPath. It extracts the ELI levels, titles and abbreviations, dates (entry into force, expiry, publication), the table of contents, official footnotes, and one `Article` per article or paragraph, each with its eId, heading, text and validity. It also builds article fingerprints, which combine the article number and the norm abbreviation (for example "§ 7 BGB"). Search uses them to boost an exact article match to the top.
3. Expressions marked *gegenstandslos* (obsolete) or *bedingtes Inkrafttreten* (conditional entry into force) raise `IllegalStateException` and are **skipped with a warning**. Parser, XPath, validation and IO errors are logged as errors and also yield `Optional.empty()`.
4. Back in `IndexNormsService`, each work is validated as a whole: expressions without an entry-into-force date are dropped, only the latest expression may lack an expiry date, and if the remaining expressions' in-force ranges overlap, **the whole work is dropped** (the list is cleared with a warning). After that the time-relevance windows are assigned.
5. The full citation (*Vollzitat*) does not come from the expression's LDML. It is read once per work from the work-level `metadaten.xml` by `NormWorkMetadataMapper.parseVollzitat` (namespace `…/schema/norm-work-metadata/0.1`) and copied onto every expression (see [S3-to-OpenSearch index sync](index-sync-pipeline.md#norms-are-indexed-per-work)). A blank, missing or unparsable citation yields none.

The `prototype` profile passes `isPrototype=true` into the norm parser, because prototype data has no valid in-force dates until 2028.

## Extension points

- New field on an existing kind: extend the JAXB model under `models/ldml/…` (or the XPath constants for norms), the mapper, the entity, and the index template in `resources/openSearch/` (see [OpenSearch indices and schema](../search/opensearch-indices.md)). Add it to the JSON-LD schema mapper too if the API should expose it.
- New document kind: add a bucket, a `BaseIndexService` subclass with `mapFileToEntity` and `getIdFromFilename`, an `IndexSyncJob` subclass with its own status file, and a `--task` target.

## Tests

- Mapper unit tests in `backend/src/test/.../mapper/`, using LDML fixtures from `testFixtures` and the norm test-data builder (ADR 0023).
- `LiteratureLdmlToOpenSearchMapperIntegrationTest` and `AdministrativeDirectiveLdmlToOpenSearchMapperIntegrationTest` in `integrationTest`.
- See [Backend testing](../../testing/backend-testing.md) for how these suites run.
