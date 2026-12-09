# Static and relational-mirror QA

- Schema: 84 tables, 551 columns, 180 declared foreign keys.
- Seed: 17,724 records across 32 populated tables.
- 1,085 stable entities; 1,085 common definitions; 2,170 lightweight category mappings.
- 92 coded questions and 4 reflections. 292 fields; 559 options; 52 data points; 7 formulas; 43 expressions; 155 expression nodes.
- 13 locales; 1,170 keys; 10,662 draft translation rows; 4,548 missing key-locale combinations.
- All declared FK targets and referenced unique keys exist; schema order and seed columns checked.
- Seed enum domains, declared string lengths, source hashes, candidate attribute references, formula target references and primary/unique keys checked.
- Inserted all seed data in a simplified in-memory SQLite relational mirror, preserving FK/unique constraints, defaults and generated root/authority markers. PRAGMA foreign_key_check returned no rows.
- Every property name from the old questionnaire catalogue accounted for in typed columns or relation rows. This is a conversion of the existing seed, not an independent second extraction of the Word questionnaire.
- No structured configuration stored in text fields; no MySQL JSON columns.

**Not tested:** MySQL 8.4 DDL/stored procedure execution, application-level rule evaluation, publication, API mapping or linguistic accuracy. SQLite is not a MySQL syntax/behaviour test. Codex must execute the actual scripts on a fresh MySQL 8.4 instance, then run the verification script and application tests.
