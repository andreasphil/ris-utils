---
type: concept
title: Document kinds and identifiers
description: The portal's domain model. Covers the four document kinds (legislation, case law, literature, administrative directives) and translations, how each is identified (ELI work/expression/manifestation, document numbers, ECLI), how identifiers map to S3 keys, API paths and frontend routes, and why German terms appear in the code.
tags: [domain, concepts, eli, frbr, ecli, legislation, case-law, literature, glossary]
verified:
  - by: openwiki/0.9.0
    at: 2026-12-08T12:57:25.389Z
sources:
  - id: openwiki-source-5486fc2ed3662c285b6de82d
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/controller/api/TranslatedLegislationController.java
  - id: openwiki-source-5179fe178db59f04b01a6a27
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/mapper/LiteratureTypeMapper.java
  - id: openwiki-source-dedbc40db0cecefe818639ec
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/mapper/LiteraturnachweisSchemaMapper.java
  - id: openwiki-source-0587f4c335034659a928a6d9
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/models/DocumentKind.java
  - id: openwiki-source-e609c628a7885d64696bbb34
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/utils/eli/EliFile.java
  - id: openwiki-source-55764cedbee3812dcfd5cf0b
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/utils/eli/ExpressionEliPath.java
  - id: openwiki-source-4b3c44043212ef3fe4907100
    resource: repo://backend/src/main/java/de/bund/digitalservice/ris/search/utils/eli/WorkEliPath.java
  - id: openwiki-source-bfc4b3b51d40bbca7778dc85
    resource: repo://doc/adr/0008-use-manifestations-as-the-primary-entity-for-legislation.md
  - id: openwiki-source-bcace2c23100219ba21f9305
    resource: repo://doc/adr/0024-use-german-for-domain-specific-terms-in-code.md
  - id: openwiki-source-1f2641df6b5260fff95f5246
    resource: repo://frontend/src/middleware/normsRisAbbreviationRedirect.ts
generated: { by: "claude-code", at: "2026-12-08T12:57:25.389Z" }
---

# Document kinds and identifiers

The portal publishes four **document kinds** (*Dokumentarten*), plus English translations of selected laws. Each kind has its own S3 bucket, OpenSearch index, API resource and frontend route. Identifiers are what tie all of these together.

| Kind | German / UI term | Identifier | S3 key → ID | API resource | Frontend route |
| --- | --- | --- | --- | --- | --- |
| Legislation | *Gesetze und Verordnungen*, Normen | ELI (expression level) | `eli/…/{pointInTimeManifestation}/{subtype}.{format}` → expression ELI | `/v1/legislation/eli/…` | `/gesetze/eli/…` |
| Case law | *Rechtsprechung*, Gerichtsentscheidungen | document number, e.g. `STRE201770751`. ECLI as alternative ID | `{dokNr}/{dokNr}.xml` → `{dokNr}` | `/v1/rechtsprechung/{dokNr}` | `/gerichtsentscheidungen/{dokNr}` |
| Literature | *Literaturnachweise* | document number with `LU` (ULI) or `LS` (SLI) at characters 3–4 | `{dokNr}/{dokNr}.xml` → `{dokNr}` | `/v1/literaturnachweise/{dokNr}` (older: `/v1/literature/{dokNr}`) | `/literaturnachweise/{dokNr}` |
| Administrative directives | *Verwaltungsvorschriften / Verwaltungsregelungen* | document number | `…/{dokNr}.akn.xml` → `{dokNr}` | `/v1/administrative-directive/{dokNr}` | `/verwaltungsregelungen/{dokNr}` |
| Translations | *Übersetzungen* | file name / ID from `translations/data.json` | portal bucket `translations/…` | `/v1/translatedLegislation` | `/translations`, `/translations/{id}` |

`DocumentKind` (backend `models/DocumentKind.java`) holds the per-kind sitemap and bulk-ZIP path segments and the `extractIdFromFileName` rules above. The frontend has its own `DocumentKind` enum in `~/types/api`, used by search and routing.

## Legislation and FRBR/ELI

LegalDocML.de follows the FRBR model, and the portal addresses norms with **ELI** (European Legislation Identifier) paths. There are three levels, each a Java record in `utils/eli/`:

| Level | Meaning | Format | Class |
| --- | --- | --- | --- |
| Work | The law as an abstract entity, e.g. the *Mindesturlaubsgesetz* | `eli/{jurisdiction}/{agent}/{year}/{naturalIdentifier}` | `WorkEliPath` |
| Expression | One version (*Fassung*) of the work at a point in time, in one language | `…/{pointInTime}/{version}/{language}` | `ExpressionEliPath` |
| Manifestation | A concrete file of that expression | `…/{pointInTimeManifestation}/{subtype}.{format}`, e.g. `regelungstext-1.xml` | `ManifestationEliPath`, `EliFile` |

- **The API's legislation entity is the expression** (ADR 0008). A search can return several expressions of the same work. There is no separate work entity in the index.
- `EliFile.fromString` parses a full S3 key with a regex and returns `Optional.empty()` for anything that is not a manifestation path. This is how the importer and the sitemap job ignore unrelated files.
- An expression has **articles** (*Paragrafen/Artikel*, addressed by `eId`), stored in a separate `articles` index. They can be retrieved as HTML (`…/{articleEid}.html`), and their versions through `/v1/article`.
- **Time relevance**: the expressions of a work get consecutive validity windows, and `mostRelevantOn=<date>` selects the expression that is current on that date (see [Simple search](../backend/search/simple-search.md)). Entry into force (*Inkrafttreten*) and expiry (*Außerkrafttreten*) are the source dates.
- **Abbreviations**: norms carry an official abbreviation and a RIS abbreviation (*risAbbreviation*). The frontend route `/gesetze/{risAbbreviation}` redirects to the current expression (see [Document detail pages](../frontend/document-pages.md)).

## Case law

- The **document number** (*Dokumentnummer*, four letters + nine digits, enforced on the ZIP endpoint as `^[a-zA-Z]{4}\d{9}$`) is the primary key. It equals the FRBR work identifier in the LDML.
- **ECLI** (European Case Law Identifier) and **file number** (*Aktenzeichen*) are searchable alternative identifiers, together with deviating ECLIs and file numbers (*abweichende …*), and get exact-match boosts in search.
- Courts are described by type, location and jurisdiction (*Gerichtstyp*, *Gerichtsort*, *Gerichtsbarkeit*) and the judicial body (*Spruchkörper*).
- Decisions link to previous and ensuing decisions (*vorgehende/nachgehende Entscheidungen*) and to citations (*Zitierungen*: active citations from this document and passive citations to it) across case law, literature and administrative directives.
- The document type (*Dokumenttyp*) is a long controlled list (Urteil, Beschluss, Teilurteil, …). Search groups it into Urteil, Beschluss and other.

## Literature

Literature references come in two kinds: **ULI** (*unselbständige Literatur*, published as part of something else, such as a journal article) and **SLI** (*selbständige Literatur*, standalone publications). The kind is encoded in the document number. Both now share one LDML schema and are stored like case law, one folder per document (`{dokNr}/{dokNr}.xml`), see [LDML to OpenSearch mapping](../backend/ingestion/ldml-mapping.md#literature-uli-and-sli). In API responses the kind shows up as `literaturtyp` (`uli`/`sli`).

## Language in code (ADR 0024)

Domain terms that have no exact English equivalent stay German in code, for example `Rechtsprechung`, `Zitierungen`, `Fassung`, `Aktenzeichen`, `Normenkette`, `vorabdokument`. Older code uses English translations (`CaseLaw…`, `fileNumber`). These are renamed when the code is touched anyway, not in bulk, so both styles exist side by side, for example `/v1/rechtsprechung` replacing `/v1/case-law` and `/v1/literaturnachweise` next to `/v1/literature`. ADR 0027 extends this to all API paths and response fields, and ADR 0031 to OpenSearch field names.

`doc/readme/glossary.md` lists the `ris:` LDML metadata elements with German and English descriptions and the XSD each comes from. It is the reference for the meaning of fields such as `ris:aktenzeichenListe` or `ris:dokumenttyp`.

## Availability per environment

Not every kind is public everywhere. Under the `production` profile the backend does not register the literature, administrative directive and Rechtsprechung controllers (see [Public REST API](../backend/api/rest-api.md#profile-gated-controllers)). The frontend hides features behind the `privateFeaturesEnabled` flag (see [Frontend application architecture](../frontend/app-architecture.md)).
