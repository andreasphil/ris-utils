# Files

- [S3-to-OpenSearch index sync](index-sync-pipeline.md) - How documents get from the per-kind S3 buckets into OpenSearch. Covers the --task import targets, changelog polling, status files in the portal bucket, incremental vs. full reindex, the indexedAt sweep, per-work processing for norms, local filesystem storage and the E2E importer.
- [LDML to OpenSearch mapping](ldml-mapping.md) - How LegalDocML XML for each document kind is turned into OpenSearch entities. Case law, literature (ULI/SLI) and administrative directives are unmarshalled with JAXB, norms are parsed with XPath. Also covers which validation failures skip a document and which drop a whole norm work.
