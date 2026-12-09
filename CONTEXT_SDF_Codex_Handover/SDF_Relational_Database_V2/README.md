# SDF relational database V2 — Codex handover

> Historical design package. Its DDL, seed installation instructions and QA results describe the proposed design. For changes to the running portal, use the [MariaDB handover](../context_dum/mariadb.md).

**Decision:** the SDF database is fully relational. There are no JSON columns, JSON strings used as hidden configuration, serialized rule trees, response arrays, or raw API payloads persisted in SDF. Standard JSON API transport is permissible, but the server must validate and normalize it into relational rows. CSV is a bulk import/export interchange, not the application persistence model.

## How to use this package

Use this package together with the previously supplied SDF functional handover and the uploaded Questionnaire V1.3. This package supersedes all JSON-storage proposals, old `version_definition`, old SQL schema and previous seed scripts, including the old `catalog.json` import route. Do not mix the old and new schemas/seeds. Do not interpret the previous prototype rules as approved policy.

| File | Use |
|---|---|
| `001_schema_relational.sql` | Fresh MySQL 8.4 schema, 84 tables, 551 columns, 180 declared foreign keys |
| [V1.3 questionnaire SQL seed](002_seed_questionnaire_v13_relational.sql) | Complete historical draft seed. Its INSERT statements preserve all 17,724 records across 32 tables. |
| `003_verify_seed.sql` | Counts, category coverage, classification master, translation coverage and zero-JSON-column checks |
| `DATABASE_CONTRACT.md` | Normative database design and service behaviour for Codex |
| `translation_matrix.csv` | Editable thirteen-language translation matrix |
| `english_source.csv` | Baseline English text/hash for the translation helper |
| `complete_translation_seed.py` | Generates a draft-only supplementary SQL file from reviewed matrix |
| `QA_report.md` | Historical validation results and limitations |

The translation matrix preserves the gaps as empty locale cells.

## Database installation

Both developers first review `DATABASE_CONTRACT.md` and the schema. Use a new empty development database, not the existing Sai Connect database. Set a fresh test schema to `utf8mb4` with the chosen MySQL 8.4 collation. Example, after creating the isolated database and granting the dev migration account appropriate permissions:

```sh
mysql --default-character-set=utf8mb4 -u sdf_migration -p sdf_dev < 001_schema_relational.sql
mysql --default-character-set=utf8mb4 -u sdf_migration -p sdf_dev < 002_seed_questionnaire_v13_relational.sql
mysql --default-character-set=utf8mb4 -u sdf_migration -p sdf_dev < 003_verify_seed.sql
```

Use the CLI without `--force`; DDL can commit independently in MySQL, so an installation failure requires inspection and rebuilding the disposable database. The seed is transaction-protected and intended only for the initial empty schema. It uses deterministic IDs for reproducible fixtures; application code must use stable codes and FK relationships, not rely on specific numeric IDs. Never apply the seed to a populated database, disable FK checks to bypass an error, or change an applied migration. If any previous schema already contains real data, Codex must prepare a reviewed migration with mapping, backup, rehearsal, reconciliation and rollback; this package is not an in-place migration.

## Seed scope and limitations

The 1,085 existing entities have 1,085 BASE definitions, rather than two full configuration copies. 2,170 lightweight category mappings initially associate both categories with the same definitions. They are **UNCONFIRMED** for functional review. Two framework version 1 drafts pin the same common configuration release and the same translation release. Category variants are created only when necessary. Four classifications E, C, EN and D are seeded; there are no invented indicators, grades, gradation thresholds or transition rules. There are 24 inherited visibility conditions, 12 explicit membership validation conditions, seven formulas, 43 expressions and 155 nodes. Source mappings are candidates; actual Sai Connect endpoints, paths, value-code mappings and source precedence require an approved contract. The questionnaire conversion retains earlier source assumptions: OD-06 is advance notice in the supplied V1.3, OD-12 coverage and OD-13 timeliness; OD-17 provisionally uses text; Vidya Jyoti school heading is normalized in the prior draft; category scope and conditional applicability require review. Do not silently apply the older OD-06 removal instruction to this code.

All 13 requested languages are registered. English has 1,170 keys; each other language has 791 draft entries, including four added classification labels. The 4,548 outstanding translations (379 per non-English language, including classification descriptions) are not disguised as English translations. Only English is initially active. All releases remain draft; linguistic review and language enablement are explicit. To complete translations, edit the matrix preserving source keys/hash and run:

```sh
python complete_translation_seed.py translation_matrix.csv --output 004_translation_completion.sql
mysql --default-character-set=utf8mb4 -u sdf_migration -p sdf_dev < 004_translation_completion.sql
```

The helper refuses incomplete matrices unless `--allow-partial` is explicitly requested for draft work; refuses edits to reviewed/approved content or a published release. `003_verify_seed.sql` reports the initial seed counts, which will legitimately change after translation completion.

## Division of developer responsibilities

Developer 1 owns common definition/variant management, publication, indicator classification, translation management, rule builder/evaluation, cycle/snapshot configuration and reviewed database migrations. Developer 2 owns authentication/RBAC, API integration and relational source normalization, Convenor renderer and typed response capture, repeatable record handling, submission and dashboards/exports. Agree typed DTOs, effective-definition resolution and transaction boundaries before parallel work. Both review migrations and shared contracts; do not build separate incompatible database models. Follow the previous functional delivery gates and the new acceptance tests in `DATABASE_CONTRACT.md`.

## Validation performed

All seed rows were inserted in a simplified SQLite relational mirror to validate FK/unique constraints and insert ordering; static checks covered enum values, source hashes, stable references and field lengths. **Actual MySQL 8.4 execution, API behaviour, rule engine and language accuracy have not been verified.** Use the test database and verify before application implementation. See `QA_report.md`.
