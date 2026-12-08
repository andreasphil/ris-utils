---
type: testing
title: Backend testing
description: How the backend is tested. Covers the three Gradle JVM test suites (test, integrationTest with Testcontainers OpenSearch and S3Mock, dataTest for search quality against a data set), the shared testFixtures (the `test` profile, XML validators backed by the ris-xml-schema grammars, LDML samples, NormTestDataBuilder), the E2E fixtures in backend/e2e-data, and how to run each suite.
tags: [testing, backend, junit, testcontainers, opensearch, fixtures, gradle]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-08T12:57:25.389Z
sources:
  - id: openwiki-source-3faa2b7bad407fd5927e0131
    resource: repo://backend/build.gradle.kts
  - id: openwiki-source-720c4d806b6f471527140feb
    resource: repo://backend/src/dataTest/java/de/bund/digitalservice/ris/search/miscellaneous/BaseApiSearchDataTest.java
  - id: openwiki-source-0164828c1acd0ada1fcbbb57
    resource: repo://backend/src/dataTest/java/de/bund/digitalservice/ris/search/miscellaneous/NormsApiSearchDataTest.java
  - id: openwiki-source-09878599aa2586bcc0dbf02e
    resource: repo://backend/src/integrationTest/java/de/bund/digitalservice/ris/search/config/ContainersIntegrationBase.java
  - id: openwiki-source-804ce346726ada83c49d6844
    resource: repo://backend/src/testFixtures/java/de/bund/digitalservice/ris/builder/NormTestDataBuilder.java
  - id: openwiki-source-8832452ed1c21552a3086202
    resource: repo://backend/src/testFixtures/java/de/bund/digitalservice/ris/builder/NormWorkMetadataTestDataBuilder.java
  - id: openwiki-source-000524a5277309e11a905a47
    resource: repo://backend/src/testFixtures/java/de/bund/digitalservice/ris/utils/LiteratureXmlValidator.java
  - id: openwiki-source-937e93801fb8cda10588635b
    resource: repo://backend/src/testFixtures/java/de/bund/digitalservice/ris/utils/NormXmlValidator.java
  - id: openwiki-source-f9444f090e8083d9f9bb2c1d
    resource: repo://backend/src/testFixtures/java/de/bund/digitalservice/ris/utils/XmlValidator.java
  - id: openwiki-source-ba5af929d63be22e6045b710
    resource: repo://backend/src/testFixtures/resources/application.properties
  - id: openwiki-source-0917eab84cccd3695b3418b4
    resource: repo://doc/adr/0023-norm-test-data-builder.md
generated: { by: "claude-code", at: "2026-12-08T12:57:25.389Z" }
---

# Backend testing

## Suites

`backend/build.gradle.kts` registers three JVM test suites (JUnit Jupiter). All of them can use the `testFixtures` source set.

| Suite | Source | Run | What it covers |
| --- | --- | --- | --- |
| `test` | `src/test` | `./gradlew test` | Unit tests for mappers, services, controllers (MockMvc), utils, XSD/schema checks, plus architecture rules with ArchUnit (`ArchitectureFitnessTest`) |
| `integrationTest` | `src/integrationTest` | `./gradlew integrationTest` | The Spring context with a real OpenSearch and an S3 mock in Docker (Testcontainers): repositories, index templates and aliases, search ranking, highlighting, import jobs, bulk export, security headers, API keys, rate limiting, Swagger/OpenAPI generation |
| `dataTest` | `src/dataTest` | `./gradlew dataTest` | Search-quality checks against a populated index. Not part of the regular CI run |

`integrationTest` and `dataTest` are set to run after `test` and `check`. `integrationTest` is followed by `jacocoTestReport`. CI runs `./gradlew sonar` (unit tests and coverage), then `integrationTest` (see [Build, CI and deployment](../operations/build-ci-and-deployment.md)).

## Integration test base (`ContainersIntegrationBase`)

Most integration tests extend `ContainersIntegrationBase`:

- In a static initializer, it starts a `CustomOpensearchContainer` (OpenSearch Testcontainer, with **reuse enabled**, so repeated local runs reuse the container) and a `CustomS3MockContainer`. `@DynamicPropertySource` points `opensearch.port` and `s3mock.endpoint` at them.
- The backend's normal startup then applies the real index templates and aliases (see [OpenSearch indices and schema](../backend/search/opensearch-indices.md)), so tests exercise the production analyzers, field aliases and mappings.
- It autowires repositories, buckets, the S3 clients and the search services. `CaseLawRepository` is a `@MockitoSpyBean`, so tests can inject failures.
- `loadDefaultData()` loads the standard entities. `@AfterAll cleanup()` empties the buckets and the repositories. The test class lifecycle is `PER_CLASS`.
- `PostHogTestConfig` replaces the PostHog client.

The suites run with the **`test` profile**, set in `src/testFixtures/resources/application.properties`. That file also raises the default rate limit to 1 000 000 (the suite sends many requests), configures a test API key (`prefix_` + `test`), and sets the public-files bucket name. In the `test` profile everything is permitted (security), and the dev OpenSearch client config applies.

Running locally needs Docker. The tests are CPU-heavy. Stop other OpenSearch containers you don't need, and use `--rerun-tasks` if Gradle reports the tests as up to date.

## Test data

| Source | Contents | Used by |
| --- | --- | --- |
| `src/testFixtures/java/.../builder/NormTestDataBuilder` | Fluent builder that generates valid norm LDML, creates GUIDs and eIds automatically, and validates the result against the norm XSDs (ADR 0023) | Norm mapper, indexing and search tests. Use it instead of raw XML or templates |
| `src/testFixtures/java/.../builder/NormWorkMetadataTestDataBuilder` | `buildMetadatenXml(vollzitat[, standangabe, standDerDokumentarischenBearbeitung])` marshals the production `NormWorkMetadata` JAXB model into a work-level `metadaten.xml` and validates it against `schema/norm-work-metadata.xsd`. The full citation and the Stand values live there, not in the expression LDML | Norm indexing tests that need a *Vollzitat* or Stand |
| `src/testFixtures/resources/templates/case-law/` | Pebble template for case law LDML | Case law tests |
| `src/testFixtures/resources/data/LDML/…` | Sample literature (`XXLU…`, `XXLS…`) and administrative directive files | Mapper and integration tests |
| `ris-xml-schema` (GitHub Packages dependency, also on the `testFixtures` classpath) | XSD grammars for norms, case law and literature, loaded from the classpath under `schema/…` (for example `schema/norm-regelungstext.xsd`, `schema/literature-uli.xsd`, `schema/caselaw-decision.xsd`). They replaced the copies that used to live in `src/testFixtures/resources/Grammatiken/` | `NormXmlValidator`, `CaseLawXmlValidator`, `LiteratureXmlValidator`, builder validation |
| `src/testFixtures/java/.../LoadXmlUtils`, `ZipTestUtils`, `SharedTestConstants` | Helpers | Various |
| `backend/e2e-data/{norm,caselaw,literature,administrative-directive,portal}` | Bucket layout used by the `e2e` profile | Imported at backend startup for Playwright tests (see [Local development](../operations/local-development.md#backend-profiles-locally)) |

Changing anything in `backend/e2e-data` changes what the frontend E2E tests see, including mobile-only tests, so run the affected Playwright specs too (see [Frontend and E2E testing](frontend-testing.md)).

## Data tests

`dataTest` classes (`NormsApiSearchDataTest`, `RechtsprechungApiSearchDataTest`, based on `BaseApiSearchDataTest`) start the app with `@SpringBootTest(webEnvironment = DEFINED_PORT)` and call it with REST-assured at `http://localhost:8080`. They work against whatever OpenSearch the active profile points to. Each test pages through up to 1000 documents, collects identifiers such as norm abbreviations, searches for each one, and asserts that the document is the **first hit in more than 95%** of cases. They measure ranking quality on realistic data, so run them against an index with production-like content, not the E2E fixtures.

## Where to add a test

- Pure mapping or parsing: a unit test in `src/test/.../mapper` with `NormTestDataBuilder` or a fixture.
- Anything that depends on analyzers, field aliases, query structure or ranking: an integration test extending `ContainersIntegrationBase`. Examples: `SimpleSearchServiceIntegrationTest`, `TargetedSearchIntegrationTest`, `HighlightedSearchIntegrationTest`, `AdvancedSearchServiceIntegrationTest`.
- Job behavior across S3 and OpenSearch: `jobs/` integration tests, for example `BulkExportJobIntegrationTest`.
- Security and HTTP behavior: `miscellaneous/` (`ApiKeyIntegrationTest`, `CSPHeadersIntegrationTest`, `TrailingSlashFilterIntegrationTest`) and `config/ratelimiting`.
