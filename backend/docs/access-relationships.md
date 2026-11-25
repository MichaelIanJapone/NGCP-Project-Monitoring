# Access database relationship report

## Sources

The request attachment contained the backend specification. Two Access files in Downloads matched the database name. The user confirmed SISD Management System Backend (1).accdb as the authoritative source. The exact-name copy is shown for comparison.

Both files opened through Microsoft Access DAO. The inspection read every field of every non-system record, including multivalued child records, and captured table definitions, indexes, lookup metadata, relations, row counts, and source checksums. The catalogs contain metadata only. Access-internal MSys tables are outside the business schema.

- [Exact-name catalog](access-catalog.json)
- [Numbered-copy catalog](access-catalog-alternate.json)
- [Reproducible inspection script](../scripts/inspect-access.ps1)

## Tables and identifiers

The two catalogs enumerate all 19 non-system tables, including the empty Access scratch table, and every field with its DAO type, size, attributes, required flag, lookup source, and bound column. All tables have an AutoNumber Long Integer ID primary key. OTCA Number and SIS ID are business identifiers without unique constraints in either version. SIS ID has a nonunique index.

DAO business field types include Long Integer (4), Date/Time (8), Short Text (10), Long Text (12), Decimal (20), multivalued Long Integer (104), and multivalued Text (109). Attribute 32768 identifies Access hyperlinks. Preserve the date/time values during import and project them to calendar months for readiness calculations. Preserve nullable statuses and Access hyperlink components during data conversion.

| Table | Exact filename | Numbered copy |
| --- | ---: | ---: |
| Categories of Grid Connection | 5 | 5 |
| GEA Status | 6 | 6 |
| Grid Connection Requirements | 0 | 2 |
| Memo Request Lists | 0 | 2 |
| Memo Request Type | 6 | 6 |
| NGCP Region-District | 21 | 21 |
| NGCP Substation | 0 | 2 |
| OTCA (PASS COTA-COTA Stage) List | 0 | 2 |
| OTCA (SIS-FS Stage) List | 0 | 1 |
| Power Plant Connection Voltage Level | 7 | 7 |
| Power Plant List | 9 | 9 |
| Power Plant Location | 6 | 6 |
| Power Plant Type | 11 | 11 |
| SIS Third Party Provider | 0 | 3 |
| SISD Personnel | 18 | 19 |
| Status of Power Plant Connection (EDD) | 9 | 9 |
| TDP Mother Project List | 0 | 2 |
| TDP Project Component | 0 | 2 |
| ~TMPCLP525581 | 0 | 0 |

## Relationships

Both versions declare 21 business relationships, all with DAO attribute 2 (referential integrity is disabled). The table below shows the effective keys based on the bound column of each lookup. An asterisk marks cases where Access relation metadata names a display field, while the lookup binds the numeric ID. Validate these IDs against the parent records during import. Single-value references allow zero or one parent per child and multiple children per parent. Multivalued references require PostgreSQL junction tables.

| Child field | Parent key | Child can reference |
| --- | --- | --- |
| Power Plant List / Plant Type | Power Plant Type.ID * | One |
| Power Plant List / Plant Location | Power Plant Location.ID * | Many |
| Power Plant List / GEA Status | GEA Status.ID | One |
| Power Plant List / Plant Connection Status (EDD) | Status of Power Plant Connection (EDD).ID | One |
| NGCP Substation / NGCP Region-District | NGCP Region-District.ID * | One |
| NGCP Substation / Province | Power Plant Location.ID * | One |
| PASS/COTA / PASS COTA Engineer | SISD Personnel.ID * | One |
| PASS/COTA / Power Plant Name | Power Plant List.ID | Many |
| PASS/COTA / NGCP Substation Connection | NGCP Substation.ID * | One |
| PASS/COTA / Voltage Level | Power Plant Connection Voltage Level.ID * | One |
| PASS/COTA / SIS Stage | SIS/FS.ID | One |
| SIS/FS / SIS Engineer in Charge | SISD Personnel.ID | One |
| SIS/FS / QSP Name | SIS Third Party Provider.ID | One |
| SIS/FS / Power Plant Name | Power Plant List.ID | One in exact filename, many in numbered copy |
| SIS/FS / Categories of Grid Connection Requirement | Categories of Grid Connection.ID | One |
| Grid Connection Requirements / SIS Report | SIS/FS.ID | One |
| Grid Connection Requirements / Equivalent TDP Project Components | TDP Project Component.ID | One |
| TDP Project Component / TDP Mother Project | TDP Mother Project List.ID | One |
| Memo Request Lists / Project Involved | Power Plant List.ID | Many |
| Memo Request Lists / Memo Request Type | Memo Request Type.ID | Many |
| Memo Request Lists / Assigned Engineer | SISD Personnel.ID | One |

The declared path from plants to TDP runs through SIS/FS, Grid Connection Requirements, and TDP Project Component. There is also an OTCA-to-SIS/FS link. The exact-name file has no rows in the engineering tables to verify how these paths are used in practice. The authoritative copy stores three PASS/COTA plant references across two OTCA records and two SIS/FS plant references on a single study. Both connection requirements resolve to a study and component. All populated references in the 21 declared relationships resolve to existing parent IDs. The numbered copy changes the SIS/FS plant reference to a multivalued lookup. It also changes the two PASS/COTA coordinate fields and plant completion percentage from Long Integer to Decimal.

## Readiness and PostgreSQL design implications

- DOE Target COD maps to Power Plant List / Target Commercial Operation Date (COD) as per DOE File. TDP stores separate mother-project and component completion dates. There is no field explicitly named TPDC ETC. Return component-level dates along the declared path when using component ETC, with no plant-wide ETC until a selection rule is confirmed.
- Access exposes Interim Solution Confirmed as a planning-risk status and stores approved interim connection details and dates in Memo Request Lists. Confirm which legacy evidence establishes active interim coverage. Record coverage independently of schedule alignment.
- The Access lookup metadata lists valid UI choices for plant, OTCA, COTA, SIS, FS, and Memo statuses. The catalogs preserve those choices. Counter status fields are text and do not establish countdown or pause rules.
- Preserve legacy IDs per source table. Resolve lookup values by bound ID and validate them before loading PostgreSQL foreign keys. Preserve the separate PASS/COTA, SIS/FS, and Memo records. Represent all multivalued references as junction tables.
- Link SISD Personnel to a separate login account entity. The source contains personnel designations and a multivalued section field. It contains no verified reporting-line history, application assignment history, or Memo letter review history. Those are application-owned records. Imported Memos need identifiable legacy provenance without generated approval events.
