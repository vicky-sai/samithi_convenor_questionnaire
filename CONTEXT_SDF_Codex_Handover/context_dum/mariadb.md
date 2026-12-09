# MariaDB storage

Local development and the hosted application use MariaDB via `mysql2/promise`. The server reads the configured database credentials. Dates are read as strings and the connection timezone is UTC. The database guide below is based on current application SQL and repository DDL. Inspect the target database read-only when an exact installed column or index matters. [Configuration](../../server/config.js) · [Connection pool and transactions](../../server/database.js)

## Follow a record

| Start here | Relationship and meaning | Code that reads or writes it |
| --- | --- | --- |
| Framework, question and language | `framework_version` and `version_definition` bind stable `master_entity` identifiers to a particular edition. Translation keys, releases, entries and locale rows connect wording to a release. Indicator settings and evidence links use `indicator_setting` and `indicator_input`. | [Catalogue storage](../../server/catalog-store.js) · [Editions](../../server/framework-editions.js) |
| Cycle and coverage | `assessment_cycle` identifies the cycle, reporting dates and current snapshot generation. `cycle_framework` binds a category to its framework version. Captures and capture-unit rows represent the hierarchy. `snapshot_import` identifies the cycle generation. Stable unit identities survive name or hierarchy changes. | [Cycles](../../server/cycles.js) · [Snapshot storage](../../server/organisation-snapshot.js) |
| Required and pending submissions | Start with a cycle’s **confirmed coverage**. Follow its generation to the selected units and join their assessment and latest revision when present. A missing assessment is a valid “Not started” unit. Use the tracker’s shared scope and coverage joins for both totals and detail. | [Tracker SQL](../../server/submission-tracker.js) |
| Draft and submitted form | `assessment` identifies the cycle, stable unit, category and framework version. `assessment_revision` holds revision number, status and lock version. `response` and `source_snapshot` preserve answers and source evidence. Read by the requested frozen revision for historical display. | [Form persistence](../../server/form-store.js) · [Reader queries](../../server/submission-tracker.js) |
| Users and jurisdiction | `app_user`, `app_role`, `role_permission` and `user_scope` serve portal accounts. `sai_access_rule` stores member access rules. `sai_admin_profile` and `sai_admin_role` identify delegated administrators and their assignments. Translation language assignments have dedicated relational tables. | [Access checks](../../server/sai-access.js) · [Local account store](../../server/store.js) · [Profile language DDL](../../db/mariadb/admin-role-translation-language.sql) |
| Question assessment | `question_assessment_rule` binds rules to the framework version and optional cycle/category context. Child rows hold mappings, groups, conditions, operands, measures and guidance. A batch uses `evaluation_run` and `evaluation_job` for eligible frozen revisions. Per-question results and trace rows explain what was evaluated. | [Rule SQL](../../db/mariadb/question-assessment.sql) · [Rule store](../../server/question-assessment-store.js) · [Run processor](../../server/question-assessment-job.js) |
| History | `audit_event` records supported changes. `assessment_revision` supplies the submitted versions themselves. An audit entry and a frozen response serve different queries. | [Workspace operations](../../server/workspace.js) · [Revision storage](../../server/form-store.js) |

Keep new business relationships and result references relational. Existing readers do use specific structured columns, including `version_definition.definition` and `assessment_revision.portal_details`. Preserve those contracts when reading existing records. For changes to the running schema, follow current application SQL. To trace original V1.3 questionnaire content, use the [archived SQL seed](../SDF_Relational_Database_V2/002_seed_questionnaire_v13_relational.sql). For historical wording by language, use the [translation matrix](../SDF_Relational_Database_V2/translation_matrix.csv).

## Retried and concurrent writes

The browser retains a key for a pending logical operation. The server identifies an `idempotency_record` by actor, operation and request key, and compares a hash of the canonical request. Within an atomic transaction it locks the receipt, performs the operation and stores a reference to the committed result. Matching retries recover that result. Different contents with the same key yield HTTP 409. Rollback releases an incomplete reservation. A removed result can yield HTTP 410. Business uniqueness and revision checks continue to apply independently. [Client intent](../../src/request-key.js) · [Request identity](../../src/data/request-identity.js) · [Receipt handling](../../server/idempotency.js)

| Operation | Recorded business reference |
| --- | --- |
| Submit a revision / publish configuration | Submitted revision / published framework version |
| Manually run question assessment | Assessment batch |
| Generate, regenerate or apply a snapshot | Snapshot import |
| Capture organisation / finalise capture | Capture review / accepted capture |

Completed receipts become eligible for cleanup after 90 days, up to 100 in a cleanup pass during subsequent writes. No scheduled cleanup job is required. Existing repository schema scripts support known setup paths and tests. Importing the historical schema or replaying an old migration chain against an existing database is outside ordinary application startup. [Install scripts](../../package.json) · [MariaDB additions](../../db/mariadb/)
