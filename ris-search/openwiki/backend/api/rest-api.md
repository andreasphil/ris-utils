---
type: interface
title: Public REST API
description: The backend's /v1 HTTP API. Per-kind controllers return JSON-LD metadata, HTML rendered by XSLT, original XML, ZIP archives and attachments. Also covers changelog endpoints, the error format, profile-gated controllers and how the OpenAPI spec reaches the frontend.
tags: [backend, api, rest, openapi, json-ld, xslt, controllers]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-08T12:57:25.389Z
sources:
  - id: openwiki-source-bc5ee27c8669012c55c8d4c6
    resource: repo://backend/src/integrationTest/java/de/bund/digitalservice/ris/search/miscellaneous/SwaggerIntegrationTest.java
  - id: openwiki-source-17241ab92c20350d76277a20
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/config/ApiConfig.java
  - id: openwiki-source-5839021495dbcc77dc83c842
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/controller/api/AdministrativeDirectiveController.java
  - id: openwiki-source-efbb5f33cd7b827a1cff5c99
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/controller/api/CaseLawGoneController.java
  - id: openwiki-source-b7edf65f868891129fa8ca91
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/controller/api/ControllerExceptionHandler.java
  - id: openwiki-source-f2437a2cb2b7e002232f12a6
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/controller/api/LiteratureController.java
  - id: openwiki-source-7aa7f58bb71fbe5439d8b20a
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/controller/api/LiteraturnachweiseController.java
  - id: openwiki-source-893047edd0e21f01b8d86bb7
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/controller/api/NormsController.java
  - id: openwiki-source-57ae3c6efb51e6af4a273889
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/controller/api/RechtsprechungController.java
  - id: openwiki-source-612119d0d815e9193d0288ac
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/mapper/NormSchemaMapper.java
  - id: openwiki-source-a4a34b64ec4f222f11e2f0fd
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/mapper/ZitierungenSchemaMapper.java
  - id: openwiki-source-44a7be0fd44b28c1bc7fffc5
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/models/opensearch/zitierungen/Fundstelle.java
  - id: openwiki-source-7b7cfdab3a85fedea3653dde
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/schema/LegislationExpressionSchema.java
  - id: openwiki-source-2ab973b9dbea8fa3a322575b
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/schema/LiteraturnachweisSchema.java
  - id: openwiki-source-554c2b92834f142dd8073896
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/schema/MultiTypedJsonldResource.java
  - id: openwiki-source-9ad53ed04084049e04756deb
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/schema/RechtsprechungSchema.java
  - id: openwiki-source-9c9c16c4a74f7d16b67f2df9
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/schema/ZitierungRechtsprechungSchema.java
  - id: openwiki-source-176a9ee2660dcd336b47bd1c
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/service/xslt/XsltTransformer.java
  - id: openwiki-source-1047363cf615000e4c9bb694
    resource: repo://frontend/package.json
generated: { by: "claude-code", at: "2026-12-08T12:57:25.389Z" }
---

# Public REST API

The backend exposes a read-only public API under `/v1`. Paths are constants in `ApiConfig.Paths`, and the controllers live in `backend/src/main/java/de/bund/digitalservice/ris/search/controller/api/`. The portal frontend uses the same API as third-party clients. The external developer documentation is the VitePress site in `api-docs/`, with guides on formats, filters, pagination, error codes and rate limiting. Swagger UI is served at `/swagger-ui/index.html`, and its "try it out" is limited to `GET`.

## Endpoint families

| Path prefix | Controller | Purpose |
| --- | --- | --- |
| `/v1/document` | `AllDocumentsSearchController` | Search across all document kinds (simple search on the `documents` alias) |
| `/v1/document/lucene-search[/<kind>]` | `AdvancedSearchController` | Lucene query-string search, all kinds or one kind. See [Advanced search](../search/advanced-search.md) |
| `/v1/legislation` | `NormsController` | Norm search, ELI-addressed expression metadata, renditions, attachments, changelog |
| `/v1/article` | `ArticleController` | Single articles of a norm and the versions of an article |
| `/v1/rechtsprechung` | `RechtsprechungController` | Case law search, court list, decision metadata, renditions, images, changelog |
| `/v1/literaturnachweise` | `LiteraturnachweiseController` | Literature search, metadata (`LiteraturnachweisSchema`, German field names), renditions, changelog. The portal uses this one |
| `/v1/literature` | `LiteratureController` | Older English-named literature endpoint with the same operations. Still registered alongside the German one |
| `/v1/administrative-directive` | `AdministrativeDirectiveController` | Administrative directive search, metadata, renditions, changelog |
| `/v1/translatedLegislation` | `TranslatedLegislationController` | English translations of laws |
| `/v1/statistics` | `StatisticsController` | Document counts per kind (keys `legislation`, `rechtsprechung`, `literature`, …) |
| `/v1/bulk-zip-links` | `BulkZipLinksController` | Links to the bulk ZIP snapshots |
| `/v1/sitemaps/...`, `/v1/eclicrawler/...` | `SitemapController`, `EcliSitemapController` | See [Sitemaps, bulk exports, ECLI crawler and N-Lex](../publishing/feeds-and-exports.md) |
| `/v1/context.jsonld` | `JsonLdContextController` | The JSON-LD context that every schema response refers to |
| `/v1/feedback` | `FeedbackController` | Forwards user feedback to PostHog. Only in the `test` and `prototype` profiles |
| `/v1/case-law/**` | `CaseLawGoneController` | Deprecated. Answers `410 Gone` with the matching `/v1/rechtsprechung` path |

## Renditions of one document

Each document kind follows the same pattern. Case law is the example here, addressed by `documentNumber` (for example `STRE201770751`):

| Request | Source | Result |
| --- | --- | --- |
| `GET /v1/rechtsprechung/{documentNumber}` | OpenSearch | JSON-LD metadata (`RechtsprechungSchema`) |
| `GET …/{documentNumber}.html` | S3 XML → XSLT | HTML rendering. Image links point to `…/{documentNumber}/` |
| `GET …/{documentNumber}.xml` | S3 | Original LegalDocML XML |
| `GET …/{documentNumber}.zip` | S3 | Streamed ZIP of the XML and all attachments |
| `GET …/{documentNumber}/{name}.{ext}` | S3 | Image attachment (png, jpg, jpeg, gif, wmf, emf, bitmap). A placeholder PNG is returned if the image is missing |
| `GET /v1/rechtsprechung/changelog` | S3 | Changes between two points in time |

Legislation uses ELI paths instead of a document number. The levels are those described in [Document kinds and identifiers](../../concepts/document-kinds-and-identifiers.md):

- expression metadata: `/v1/legislation/eli/{jurisdiction}/{agent}/{year}/{naturalIdentifier}/{pointInTime}/{version}/{language}`
- work example: `/v1/legislation/work-example/eli/{jurisdiction}/{agent}/{year}/{naturalIdentifier}`
- manifestation renditions: `…/{language}/{pointInTimeManifestation}/{subtype}.html|.xml`, `…/{pointInTimeManifestation}.zip`
- a single article as HTML: `…/{subtype}/{articleEid}.html`
- attachments: `…/{pointInTimeManifestation}/{name}.{extension}`

## How responses are built

- **Metadata and search results** come from OpenSearch entities and go through the `*SchemaMapper` classes in `mapper/` into records in `schema/`. These are JSON-LD documents (`@context`, `@id`, `@type`) whose `@context` is `<server.back-end-url>/v1/context.jsonld`, following schema.org-like naming.
  - Legislation expressions carry `fullCitation`, the norm's *Vollzitat*. It comes from the work-level `metadaten.xml` and is the same for all expressions of a work (see [LDML to OpenSearch mapping](../ingestion/ldml-mapping.md#norms)). They also carry the optional lists `standangabe` and `standDerDokumentarischenBearbeitung`.
  - Literature metadata from `/v1/literaturnachweise` uses German field names taken from the literature LDML (`dokumentnummer`, `veroeffentlichungsJahre`, `fundstellenUnselbstaendig`, `fundstellenSelbstaendig`, `referenzenNorm`, `haupttitel`, `verfasser`, `literaturtyp` …) with the JSON-LD type `Literaturnachweis`.
  - Reference-like objects (citations, preceding and following decisions) have more than one `@type`: the common `Verweis` plus the kind of the target, for example `["Verweis", "Rechtsprechung"]`. These schemas implement `MultiTypedJsonldResource` instead of `JsonldResource`.
  - Case law metadata includes the citations as structured lists: `zitierungenRechtsprechung`, `zitierungenLiteraturSelbststaendig`, `zitierungenLiteraturUnselbststaendig` and `zitierungenVerwaltungsvorschriften`. In a literature citation's `fundstelle`, `periodikum` is an object with `abkuerzung` and `titel`. The title is stored separately in the index (`periodikum_titel`), so case law indexed before that field existed has no title until it is reindexed.
- **Which fields** go into a response follows ADR 0028: search results only carry what a filter or the result list needs, single-document responses only what the portal needs. Marked-up document text is only delivered as HTML. ADR 0027 (proposed) adds German paths and field names with schema.org mappings in the JSON-LD context, and ADR 0029 rules out API versioning before go-live, so fields are renamed and removed in place.
- **HTML** comes from LegalDocML XML in the kind's S3 bucket, run through Saxon XSLT. Norms and administrative directives use the in-repo transformers in `service/xslt/` with stylesheets under `resources/XSLT/html`. Case law and literature use transformers from the `ris-html-transformation` package (GitHub Packages). The transformer sets a `ressourcenpfad` parameter so that images resolve to the API's attachment endpoint, and turns XSLT terminate messages into `FileTransformationException`.
- **ZIP** responses are streamed (`StreamingResponseBody`) from the bucket keys that belong to the document, so large archives are never held in memory.

## Error format

`ControllerExceptionHandler` (`@ControllerAdvice`) maps exceptions to a uniform `CustomErrorResponse` of the form `{ "errors": [{ "code", "message", "parameter" }] }`:

| Condition | Status |
| --- | --- |
| Bean validation on body or parameters, custom validation, missing parameter | 422 |
| Constraint violation, type mismatch, `InvalidParameterException`, search term limit exceeded (`OpenSearchTermLimitExceeded`) | 400 |
| Missing XML element, unknown static resource | 404 |
| Access denied | 403 |
| Wrong HTTP method / unacceptable media type | 405 / 406 |
| OpenSearch fetch failure, uncategorized OpenSearch error, transformation failure, anything else | 500 (logged as error) |
| Client aborted the connection | logged, no body |

Rate-limit rejections (429) come from the filter described in [API security and rate limiting](security-and-rate-limiting.md).

## Profile-gated controllers

Some controllers exist only in some Spring profiles. This is how the API decides which document kinds are public in which environment:

- `LiteratureController`, `LiteraturnachweiseController` and `AdministrativeDirectiveController`: `dev`, `e2e`, `staging`, `uat`, `test`, `prototype`. Not in `production`.
- `RechtsprechungController` and `CaseLawGoneController`: the same list plus `default`. Not in `production`.
- `FeedbackController`: only `test` and `prototype`.

Under the `production` profile these endpoints therefore return 404. When you add an endpoint for a new document kind, choose its `@Profile` on purpose.

## OpenAPI spec and frontend types

springdoc generates the spec at `/v3/api-docs` from the controller annotations (`@Operation`, `@ApiResponse`, `@Parameter` examples). `SwaggerIntegrationTest` starts the backend, fetches `/v3/api-docs` and writes an `openapi.json`. The committed copy is `frontend/src/public/openapi.json`. The frontend generates `src/types/api-generated.d.ts` from it with `pnpm generate-api-types` (openapi-typescript, ADR 0022). When you change an endpoint's shape, regenerate the spec and the frontend types.

## Extension points

- New path: add the constant to `ApiConfig.Paths`, then annotate the controller method for springdoc.
- New response type: add a schema record and a mapper that sets `@context` from `jsonldContextPath`.
- New error type: add an `@ExceptionHandler` to `ControllerExceptionHandler` that keeps the `CustomErrorResponse` shape.
