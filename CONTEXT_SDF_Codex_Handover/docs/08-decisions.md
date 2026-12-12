# Scope decisions

## Scope and environment recorded during the database review

The portal uses its configured MariaDB database for local development and hosting. The historical V2 package documents a separate proposed schema. Use the [current schema map](../context_dum/mariadb.md) and the SQL issued by the application to determine how a feature persists its records.

Question assessment runs manually after the submission window closes. Pillar and overall gradation are recorded under [Pillar and overall gradation](#pillar-and-overall-gradation); their substantive rules are configured by administrators, not built in. Earlier statements deferring all assessment execution predate the Level 1 implementation. See the [assessment guide](../context_dum/questionnaire-and-assessment.md).

The historical [functional notes](01-functional.md) identify questionnaire wording, frequency and coverage decisions that require content-owner approval. This handover records no new content decisions.

## Additions to a published version

Approved December 2026. An in-progress cycle can take new questions and answer options without moving to another version. They are written in a working draft and appended to the published version the cycle uses with **Add questions from draft**. A published version accepts additions only: rows already in it are never changed or removed, so every submitted answer reads as before. The additions are switched off in every cycle that already uses the version, and are included like any other question in cycles created with it later. Each addition is audited against the framework and the cycle.

## Pillar and overall gradation

Approved December 2026 for Levels 2 and 3, following `SDF_Gradation_Requirements.html` and `SDF_Gradation_UI_Prototype.html`.

- **Storage.** Gradation rules, results, inputs and traces are stored in relational tables (migration 026). This replaces the JSON expression tree in [Configurable assessment engine](03-rules.md) for Levels 2 and 3. The original `rule_definition`, `evaluation_result` and `finding` tables stay unchanged.
- **Configuration.** Each category has its own master default rules in a framework version, with a copy from another category. A cycle uses its bound version's defaults until it takes its own copy, from the master, a previous cycle or another category. District, State and National frameworks are configured the same way.
- **Published versions.** A version's master defaults change only while it is a working draft, and a new draft of the same framework starts with a copy of them. Publishing is refused while they have errors, such as a rule naming an indicator that is no longer assessed. A published version's defaults are read-only; a cycle that needs different rules takes its own copy.
- **Cycle rules.** A cycle's own rules are edited in the fourth setup step, Gradation, with the assessment permission, and are checked against the cycle's own questions and settings. Saving a cycle reports rules that its question changes have made unusable. Archived cycles keep their rules unchanged, and a category taken out of a draft cycle loses its own rules.
- **Changes after a run.** As for question assessment, rules stay editable. After a run, a change needs confirmation, and the existing results are superseded and must be run again.
- **Runs.** Pillar gradation and overall gradation each have their own manual run. Pillar gradation uses authoritative question outcomes, and overall gradation uses authoritative pillar grades. Superseding question outcomes supersedes the grades made from them. A revision that fails to process is set aside with the reason, so the rest of the queue goes on, and a retry queues it again. Question assessment runs now work the same way; before, one failing revision stopped the queue.
- **Rules.** Each grade's conditions are joined by AND or OR, chosen between each pair of conditions, or by At least N. The default fallback is None, so no grade is assigned automatically. Combinations that no rule covers raise a warning, not a blocking error.
- **AND and OR combined.** Approved December 2026. The UI prototype limits conditions to flat All, Any or At least N groups, and the requirements exclude complex nested rule editors. Mixing AND and OR adds one fixed level of grouping instead: AND is read first, so conditions joined by AND form a group, and a rule is met when every condition of any one group is met. For example, 1 AND 2 OR 3 means (1 AND 2) OR 3. There are no brackets and no further nesting, and the editor shows each group in its own box. A rule whose joins are all AND or all OR is stored as All or Any, as before (migration 027).
- **Findings.** Pillar and overall findings are included in the first release.
- **Visibility.** Who sees grades is configured in Settings. Sai Connect viewers see pillar and overall grades and their findings only where **Pillar and overall grades** is switched on for their level; it starts off. Portal accounts see them with **View dashboards**, as for question outcomes. Convenors do not see grades.
