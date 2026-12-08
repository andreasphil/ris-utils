---
type: workflow
title: S3-to-OpenSearch index sync
description: How documents get from the per-kind S3 buckets into OpenSearch. Covers the --task import targets, changelog polling, status files in the portal bucket, incremental vs. full reindex, the indexedAt sweep, per-work processing for norms, local filesystem storage and the E2E importer.
tags: [backend, import, indexing, s3, opensearch, changelog, jobs]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-08T12:57:25.389Z
sources:
  - id: openwiki-source-9062d36d23ad19ae845f4ac6
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/config/obs/ObsConfig.java
  - id: openwiki-source-858cd06c79aa281abc631ada
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/importer/e2e/EndToEndImporter.java
  - id: openwiki-source-4d22ae0eb67f61d73ac62211
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/importer/ImportTaskProcessor.java
  - id: openwiki-source-86fc8dedd6fc27551d1cee7e
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/mapper/NormWorkMetadataMapper.java
  - id: openwiki-source-38f66d4bbc27d9aaa1d40672
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/repository/objectstorage/LiteratureBucket.java
  - id: openwiki-source-4891a62c865d8cb5a3a2e251
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/repository/objectstorage/ObjectStorage.java
  - id: openwiki-source-2404f6e9caacd064838fc3f5
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/service/BaseIndexService.java
  - id: openwiki-source-fb98151f24d2d6204c8e2f48
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/service/ChangelogService.java
  - id: openwiki-source-0d8e8e120fa93093fab088b6
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/service/IndexLiteratureService.java
  - id: openwiki-source-46b05a199a0ea89edb4757d7
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/service/IndexNormsService.java
  - id: openwiki-source-fcc78ac82273c923f8c5d419
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/service/IndexSyncJob.java
  - id: openwiki-source-db2757287c6f4c4297cfb95a
    resource: repo://backend/src/main/resources/application-e2e.yaml
  - id: openwiki-source-ba2c7d98f9d061ad75a1f360
    resource: repo://backend/src/main/resources/application-production.yaml
  - id: openwiki-source-040a32c14b0ae8607cb792a7
    resource: repo://backend/src/main/resources/application-staging.yaml
generated: { by: "claude-code", at: "2026-12-08T12:57:25.389Z" }
---

# S3-to-OpenSearch index sync

Upstream systems write LegalDocML XML into one S3 bucket per document kind. They also write a JSON changelog into the bucket's `changelogs/` prefix whenever they add, change or delete files. The portal polls these changelogs and replays them into OpenSearch. There is no message queue and no S3 event notification, which keeps the portal independent of any one storage provider (ADR 0013, ADR 0015).

## Triggering an import

Imports run in the backend's task mode:

```sh
java -jar backend.jar --task import_norms
java -jar backend.jar --task import_caselaw --task update_sitemaps   # tasks run in order
```

`ImportTaskProcessor` collects every value after `--task`, maps each one to a `Job`, runs the jobs one after the other and stops at the first non-zero return code. `Application`'s `CommandLineRunner` then calls `System.exit` with that code, so a failed job shows up as a failed Kubernetes CronJob run. The cron schedule is part of the deployment, not this repository. ADR 0015 mentions a 5-minute interval.

| Target | Job | Status file in portal bucket |
| --- | --- | --- |
| `import_norms` | `NormIndexSyncJob` | `norm_status.json` |
| `import_caselaw` | `CaseLawIndexSyncJob` | `caselaw_status.json` |
| `import_literature` | `LiteratureIndexSyncJob` | `literature_status.json` |
| `import_administrative_directive` | `AdministrativeDirectiveIndexSyncJob` | `administrative_directive_status.json` |

The other targets (sitemaps, ECLI sitemaps, bulk snapshots) are described in [Sitemaps, bulk exports, ECLI crawler and N-Lex](../publishing/feeds-and-exports.md).

## Changelog format

Changelog keys look like `changelogs/<ISO-8601 UTC timestamp>[-suffix].json`, and the content is one of:

```json
{ "changed": ["path/to/file.xml", ...], "deleted": ["path/to/other.xml", ...] }
{ "change_all": true }
```

`ChangelogService` lists all keys under `changelogs/`. Because the timestamps sort lexicographically, it can return every key that sorts after the last processed one. It parses each file with Jackson and strips the bucket's `versionPrefix` from the paths. A missing or unparsable changelog is logged and skipped (`Optional.empty()`). It does not stop the job.

## One sync run (`IndexSyncJob`)

<!-- openwiki: mermaid parse failed and this diagram was converted to a text fence so it does not break rendering. Fix the diagram source and restore the mermaid fence. Parser error: Heuristic: a semicolon inside a label breaks rendering; rephrase the label. -->
```text
flowchart TD
  A[load status file from portal bucket] --> B{lastProcessedChangelogFile?}
  B -- missing --> C[reindexAll startTime]
  C --> D["status := changelogs/&lt;startTime&gt;"]
  B -- present --> E[list newer changelogs, sorted]
  E --> F{for each changelog}
  F --> G{change_all?}
  G -- yes --> C2[reindexAll startTime]
  G -- no --> H{changed ∩ deleted empty?}
  H -- no --> X[IllegalArgumentException]
  H -- yes --> I[indexChangelog]
  C2 --> J[status := this changelog]
  I --> J
  J --> F
  D --> K[alertOnNumberMismatch]
  F -- done --> K
```

- **State.** `IndexStatusService` reads and writes `IndexingState` JSON (`lastProcessedChangelogFile`, `startTime`) in the **portal bucket**. ADR 0015 says the status lives in an OpenSearch metadata index. The code keeps it in S3. A missing or unreadable status file yields an empty state, and an empty state triggers a full reindex.
- **Progress is saved per changelog.** After each changelog is processed, the status file is updated. If a run fails, the next run starts after the last changelog that succeeded.
- **Failure.** An `ObjectStoreServiceException` (S3 or storage unreachable) is logged and the job returns `ERROR`, so the run fails and the same changelog is retried next time. A changelog that lists the same file under both `changed` and `deleted` throws `IllegalArgumentException`. `IndexSyncJob` doesn't catch it, so it ends the run instead of being skipped as ADR 0015 describes.
- **Sanity check.** Once nothing is left to process, `alertOnNumberMismatch` compares the number of indexable XML files in the bucket with the number of indexed entities and logs a warning if they differ. Nothing is repaired automatically.

## Indexing mechanics (`BaseIndexService`)

Case law, literature and administrative directives share `BaseIndexService<T>`. For literature, `IndexLiteratureService` rejects files whose document number has no known literature type (ULI or SLI) and maps both types with the single `LiteratureLdmlToOpenSearchMapper`:

- **Incremental (`indexChangelog`)**: `.xml` keys from `changed` are fetched in batches of 100, mapped by the subclass's `mapFileToEntity` and written with `saveAll`. `deleted` keys are turned into document IDs (`getIdFromFilename`) and removed with `deleteAllById`.
- **Full (`reindexAll(startTimestamp)`)**: every `.xml` key outside `changelogs/` is indexed, then the method deletes every entity whose `indexedAt` is before `startTimestamp`, or null. This is a mark-and-sweep: whatever was not rewritten in this run must be gone from the bucket. A full reindex is always safe to run.
- **Bad documents**: subclasses catch mapping errors (for example `OpenSearchMapperException` in `IndexCaselawService`), log them and return `Optional.empty()`. One broken XML file does not stop the batch. See [LDML to OpenSearch mapping](ldml-mapping.md).

`DateUtils.avoidOpenSearchSubMillisecondDateBug()` runs before every full reindex. It sleeps 10 ms so that the sweep threshold and the new `indexedAt` values never fall within the same millisecond, which OpenSearch could treat as equal.

## Norms are indexed per work

`IndexNormsService` implements `IndexService` directly, because a norm is a set of files under an ELI work (see [Document kinds and identifiers](../../concepts/document-kinds-and-identifiers.md)):

1. The changed and deleted paths are mapped to their **work ELI** with `EliFile.fromString`. Paths that are not ELI files are ignored.
2. For each affected work, all keys under `<workEli>/` are listed again. Each expression is parsed and stored in the `norms` index, and its articles in the `articles` index.
3. The work-level `<workEli>/metadaten.xml` is unmarshalled with JAXB into `NormWorkMetadata` (`NormWorkMetadataMapper.parse`). Its full citation (*Vollzitat*), `standangabe` and `standDerDokumentarischenBearbeitung` (trimmed, blank entries dropped) are copied onto every expression of the work. If the file is missing, unreadable or can't be parsed, the expressions simply get none of these values and the work is still indexed.
4. `addTimeRelevanceWindows` gives the expressions of a work consecutive, non-overlapping validity windows (`timeRelevanceStartDate`/`EndDate`), based on entry into force and expiry. A work with only one expression gets an open window from year 1 to 9999.
5. Expressions and articles of the work that were indexed before this run's start are deleted (`deleteByWorkEliAndIndexedAtBefore`).

So a deletion needs no special handling: if a work's files are gone, re-processing the work writes nothing and the sweep removes the old entries. If an expression can't be read from S3, it is logged and skipped, which means the sweep deletes it from the index as well.

## Storage clients

`ObsConfig` creates one `ObjectStorageClient` per bucket (`norm`, `caselaw`, `literature`, `administrative-directive`, `portal`, `public-files`):

- `staging`, `uat`, `production`, `prototype`: `S3ObjectStorageClient` (AWS SDK against the configured S3-compatible endpoint, with credentials from the secrets manager).
- `dev`, `e2e`: `LocalFilesystemObjectStorageClient`, rooted at `local.file-storage`: `backend/.local-storage` for `dev`, `backend/e2e-data` for `e2e`.

Typed wrappers (`NormsBucket`, `CaseLawBucket`, `PortalBucket`, …) inject the right client into the services.

The document buckets (norms, case law, literature, administrative directives) also take a **version prefix** from `s3.file-storage.<kind>.versionPrefix`. `ObjectStorage` prepends it to every key it reads or lists and strips it from the keys it returns, so services and changelogs keep working with unprefixed keys. The default is empty. Staging and UAT read case law, norms and literature from `V1/`, production reads case law and norms from `V1/`.

## E2E data import

In the `e2e` profile, `EndToEndImporter` listens for `ApplicationReadyEvent` and runs `reindexAll` asynchronously for case law, literature, administrative directives and norms from `backend/e2e-data`. The e2e profile also renames the OpenSearch indices (`norms_e2e`, `caselaws_e2e`, …, `documents_e2e`), so test data never mixes with dev data. Right after startup the indices may still be filling. See [Local development](../../operations/local-development.md).

## Tests

- `IndexSyncJob`, `ChangelogService` and the `Index*Service` classes have unit tests in `backend/src/test`.
- `IndexNormsServiceIntegrationTest`, `IndexCaselawServiceIntegrationTest`, `IndexStatusServiceIntegrationTest`, `CaseLawImportStatusIntegrationTest` and `LiteratureImportStatusIntegrationTest` run against Testcontainers OpenSearch. See [Backend testing](../../testing/backend-testing.md).
