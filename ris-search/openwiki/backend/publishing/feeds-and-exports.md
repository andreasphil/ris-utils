---
type: workflow
title: Sitemaps, bulk exports, ECLI crawler and N-Lex
description: Machine-facing outputs of the backend. Covers SEO sitemaps generated into the portal bucket and linked from the Nuxt sitemap, daily bulk ZIP snapshots per document kind, the incremental ECLI crawler sitemap feed for the EU e-Justice portal, and the N-Lex SOAP search endpoint.
tags: [backend, sitemaps, bulk-export, ecli, nlex, soap, jobs]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-08T12:57:25.389Z
sources:
  - id: openwiki-source-17241ab92c20350d76277a20
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/config/ApiConfig.java
  - id: openwiki-source-b13e071040d9cc56bf5c6f64
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/config/BulkExportConfig.java
  - id: openwiki-source-8e4f82ae92b71647e8510a77
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/config/SoapWebServiceConfig.java
  - id: openwiki-source-0587f4c335034659a928a6d9
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/models/DocumentKind.java
  - id: openwiki-source-df144cabe2baccbd58c6d4d5
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/nlex/service/NlexWebServiceEndpoint.java
  - id: openwiki-source-abc3caa847f6df96e02360bd
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/service/BulkExportJob.java
  - id: openwiki-source-66417b9fe56d116d1e18e9b0
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/service/BulkExportService.java
  - id: openwiki-source-4045e4416890350ea4a1cede
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/service/eclicrawler/EcliSitemapJob.java
  - id: openwiki-source-bf163053f0b2af55b290c82e
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/service/SitemapService.java
  - id: openwiki-source-91ed223363f8e55bb4e8bac1
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/service/SitemapsUpdateJob.java
  - id: openwiki-source-d99602b0e3d757ed7e67f39c
    resource: repo://frontend/config/sitemap.ts
generated: { by: "claude-code", at: "2026-12-08T12:57:25.389Z" }
---

# Sitemaps, bulk exports, ECLI crawler and N-Lex

Apart from the REST API, the backend produces outputs for crawlers and bulk consumers. All of them except N-Lex are **task-mode jobs**, started with `--task <target>` like the import jobs (see [S3-to-OpenSearch index sync](../ingestion/index-sync-pipeline.md)). They read the source buckets directly, not OpenSearch, and write into the portal or public-files bucket.

| Target | Job | Reads | Writes |
| --- | --- | --- | --- |
| `update_sitemaps` | `SitemapsUpdateJob` | all four source buckets | sitemap XML in the portal bucket |
| `generate_ecli_sitemaps` | `EcliSitemapJob` | case law bucket changelogs, `ecli_crawler_document` index | daily ECLI sitemaps + `robots.txt` in the portal bucket |
| `generate_norms_snapshot`, `generate_caselaw_snapshot`, `generate_admin_snapshot`, `generate_literature_snapshot` | `BulkExportJob` (one bean per kind, configured in `BulkExportConfig`) | the kind's source bucket | `snapshots/<kind>_<timestamp>.zip` in the public-files bucket |

## SEO sitemaps

`SitemapsUpdateJob` goes through the administrative directive, case law, literature and norms buckets in that order. For each one it:

1. lists all keys and turns each into a document ID with `DocumentKind.extractIdFromFileName`, removing duplicates,
2. splits the IDs into pages of `sitemaps.urls-per-page` (default 40 000) and writes one batch sitemap per page through `SitemapService`, with URLs built from `server.front-end-url`,
3. writes an index sitemap per kind,
4. when all kinds are done, deletes sitemap files older than the job start. Old sitemaps stay online until the new ones exist.

`SitemapController` serves the files from the portal bucket under `/v1/sitemaps/{norms|rechtsprechung|literature|administrative-directives}/{file}.xml`. The case law segment was renamed from `case-law` to `rechtsprechung` in `ApiConfig`, `DocumentKind` (which also names the sitemap folder in the portal bucket) and the frontend config together, so the old `case-law` path is no longer served. The Nuxt app's `@nuxtjs/sitemap` config (`frontend/config/sitemap.ts`) builds a sitemap of the static pages, leaves out the dynamic document routes, and appends the four backend index sitemaps. Crawlers therefore find everything through the frontend's `/sitemap_index.xml`.

The sitemap job writes sitemaps for all four kinds in every environment, including the kinds whose API controllers are off in production (see [Public REST API](../api/rest-api.md#profile-gated-controllers)).

## Bulk ZIP snapshots

`BulkExportJob.runJob` decides whether to build a new archive from the changelogs since its last successful run. That timestamp is stored in the portal bucket under `snapshot-job-state/<kind>`:

- No state yet: build a snapshot.
- No changes since the last run: keep the existing snapshot.
- A deletion (`change_all`, or a deleted `.xml`): delete the existing archives first, so a removed document is never available for download any longer, then rebuild.
- Only additions or changes, and the last snapshot is less than 24 h old: keep it. This is a daily cooldown.
- Otherwise: rebuild.

`BulkExportService.updateLatestZip` streams the archive without buffering it. A worker thread writes a `ZipOutputStream` into a 5 MB `PipedOutputStream`, while the main thread uploads the matching `PipedInputStream` to the destination bucket (`putStream`, a multipart upload on S3). If a source file disappears while the archive is being built, the worker aborts and the job reports an error. When the upload succeeds, older archives with the same prefix are deleted and the job state is saved.

For case law and literature, the key filter `includeXmlDocumentsAndAttachments` keeps the XML and its attachments but leaves out generated renditions named after their document directory (`ABC/ABC.pdf`, `ABC/ABC.html`). It compares the part before the first dot, so names with several dots are handled too. `BulkZipLinksController` (`GET /v1/bulk-zip-links`) lists the current archives for clients.

## ECLI crawler feed

The EU e-Justice ECLI search engine crawls national decisions through sitemaps that follow the ECLI schema. `EcliSitemapJob` keeps that feed up to date:

- It creates **at most one partition per day**. If sitemap files for today already exist, the job does nothing.
- **First run** (no last-processed changelog marker in the portal bucket): it writes `robots.txt`, then `writeFullDiff` compares every published decision with the stored `EcliCrawlerDocument` state and writes sitemaps for the differences. Finally it saves the newest case law changelog as the marker.
- **Later runs**: it merges all case law changelogs since the marker (`ChangelogService.getChangesFromFiles`) and writes only the changes, or a full diff if a `change_all` is included.
- Per-document publication state is kept in the OpenSearch index `ecli_crawler_document`, which lets later runs record deletions as well. Sitemaps hold at most 10 000 URLs each and are marshalled against the sitemaps.org and e-Justice `ecli.xsd` schemas (`EcliMarshaller`).
- Any `RuntimeException` (including `FatalEcliSitemapJobException` for an unreadable status) is logged and returns `ERROR`.

`EcliSitemapController` serves `/v1/eclicrawler/robots.txt` and `/v1/eclicrawler/{yyyy}/{mm}/{dd}/{file}`. The URLs written into the sitemaps start with `<front-end-url>v1/eclicrawler/`.

## N-Lex SOAP endpoint

N-Lex is the EU gateway to national legislation. `SoapWebServiceConfig` registers a Spring-WS `MessageDispatcherServlet` at `/nlex/*`, **only in the `prototype`, `dev` and `e2e` profiles**. `NlexWebServiceEndpoint` (namespace `nlex.search.ris.digitalservice.bund.de`) handles three operations:

- `request`: the payload holds an N-Lex query XML string (`nlex/schema/query`: words, boolean criteria, navigation and page). `NlexService` turns it into a norm search through `NormsService`, and `RisToNlexMapper` maps the results back to the N-Lex result schema, including errors such as a page number below 1.
- `VERSION`: returns `0.1`.
- `test_query`: returns a sample query from `WEB_INF/nlex/test-query.xml`.

`/nlex` is CSRF-exempt and public in the non-production security chains (see [API security and rate limiting](../api/security-and-rate-limiting.md)).

## Tests

- `BulkExportJobIntegrationTest` and `CaseLawBulkExportIntegrationTest` (`integrationTest/jobs`).
- `EcliCrawlerDocumentRepositoryIntegrationTest`, `NlexServiceIntegrationTest`.
- Unit tests in `backend/src/test`: `SitemapServiceTest`, `SitemapsUpdateJobTest`, `SitemapSchemaTest`, `EcliSitemapJobTest`, `BulkExportServiceTest`.
