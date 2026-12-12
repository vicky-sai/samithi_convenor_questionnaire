# Scope decisions

## Scope and environment recorded during the database review

The portal uses its configured MariaDB database for local development and hosting. The historical V2 package documents a separate proposed schema. Use the [current schema map](../context_dum/mariadb.md) and the SQL issued by the application to determine how a feature persists its records.

Question assessment runs manually after the submission window closes. Pillar and overall rule builders and their substantive policy remain future work. Earlier statements deferring all assessment execution predate the Level 1 implementation. See the [assessment guide](../context_dum/questionnaire-and-assessment.md).

The historical [functional notes](01-functional.md) identify questionnaire wording, frequency and coverage decisions that require content-owner approval. This handover records no new content decisions.

## Additions to a published version

Approved December 2026. An in-progress cycle can take new questions and answer options without moving to another version. They are written in a working draft and appended to the published version the cycle uses with **Add from draft**. A published version accepts additions only: rows already in it are never changed or removed, so every submitted answer reads as before. The additions are switched off in every cycle that already uses the version, and are included like any other question in cycles created with it later. Each addition is audited against the framework and the cycle.
