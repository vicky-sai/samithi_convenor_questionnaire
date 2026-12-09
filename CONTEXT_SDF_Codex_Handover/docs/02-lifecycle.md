# Assessment cycles and organisational snapshot

> Historical requirements and planning notes. Check current delivery status in the [portal handover](../context_dum/README.md).

The current release covers cycle setup, capture, submission, authorised reopening and monitoring. The evaluation job, assessed/finalised states, reassessment and category transition described below belong to a later release. A submitted form is complete for the current release once its frozen revision is saved. [Functional scope](01-functional.md)

Cycle fields: ID, name, reference start/end, opening/closing timestamps, timezone, status, coverage, framework bindings per category, carry-forward policy. Proposed statuses DRAFT → PREPARED → OPEN → CLOSED → ARCHIVED. Frequency configurable, not hardcoded annual. Validate dates and one binding per included category. Closing prevents ordinary writes; authorized reopening is separately logged.

The reference period identifies the activities being reported. The entry window governs when convenors can save or submit. In the current portal, each optional boundary is an inclusive calendar date in India time. An omitted boundary imposes no deadline on that side. The cycle must still be open. [Portal cycle settings](../../README.md#assessment-cycles)

## Snapshot

Agreed: one organisational snapshot table populated directly by SQL for each AssessmentCycleID. Composite identity (AssessmentCycleID, AdminLevelID, LocaleID); ParentAdminLevelID and ParentLocaleID point to same-cycle parent. National root has null parent. Include national/state/district/Samithi hierarchy and authoritative category for assessable units. LocaleID here is organisational identifier, NOT language locale. Preserve stable source unit ID across cycles or approved crosswalk. Snapshot includes names, category, parent, capture timestamp. Source SQL joins actual Sai Connect masters; source schema not supplied, so provide staging contract rather than invent joins. Load in transaction, parent-first, validate unique identities, no orphan/cycle, permitted hierarchy, category bindings, selected coverage; reconcile counts to source. Preview and approve before opening; lock after opening. Never rebuild historical snapshot from live masters. Corrections after opening require approved exception process; no silent edits. Snapshot does not grant user access: current authorized scope must also be checked.

Opening requires an approved snapshot and a published version belonging to each selected category. If validation or loading fails, keep the cycle unopened and report the affected records. Opening fixes the reference dates, selected coverage, version bindings and the cycle’s per-category questions, response options and indicator settings. Entry, resumption, reopened submissions and historical review use that same configuration. Publishing a newer framework leaves those bindings intact.

Use the selected assessable units as the denominator for coverage, including units with no saved form. Parent rows provide reporting scope. Scope unit cards, progress, history and exports to the selected cycle and the viewer’s current permissions.

## Assessment

One assessment per cycle and snapshot unit. Precreate NOT_STARTED records at opening for selected units (proposed). First save → IN_PROGRESS. Submission validates all applicable required fields, freezes source evidence and responses and pinned configuration, creates evaluation job atomically. SUBMITTED → ASSESSED → FINALISED; evaluation status separately PENDING/COMPLETE/ERROR. Pending is not a grade. Finalisation policy configurable (approval or automatic if approved). Reopen by authorized actor with reason creates new draft revision copied from previous submission; old revision/results immutable. Closing and reopen exceptions enforce server time. Reassessment under different rules is separate result run with reason, never overwrite original. Default historical view uses original authoritative final result; alternate runs labelled. Draft saves use expected revision counter; conflict returns 409. Idempotency keys on submit/evaluation. Cycle carry-forward copies only approved fields with provenance and requires reconfirmation; never copy old answers as current evidence automatically.

- **Draft.** Start each cycle with its own source evidence. Preview source changes before applying a refresh and preserve manual corrections. Reject a stale save without changing the stored revision.
- **Submit.** Check the entry window, unit permission, expected revision and applicable answers together. Failed validation leaves the draft editable within its window. A successful retry of the same submission returns the existing receipt.
- **Close and reopen.** Closing preserves drafts and submissions for authorised review. Reopening an individual submission creates a revision for that unit only. After closure, allow edits only if the approved exception covers the closed window. Audit the actor, time, reason and affected revision.

## Category transition

Evaluate eligibility separately from grade; use current and historical evidence and independent target recognition requirements. Missing scheduled cycles are gaps, not failures; do not skip them in consecutive windows. Incomparable evidence yields pending unless approved comparable reassessment exists. Decision by competent authority, reason/date/effective date/Sai Connect reference; no automatic change to category. Mid-cycle change flagged, pinned category retained. Next cycle uses authoritative new category. History linked by stable unit identity.

Record the source and target categories, recognition rule version and supporting evidence. If the source questionnaire omits evidence needed by the target category, collect it through additional questions or a separate eligibility assessment. Show changes in category, method or period alongside the unit’s history. Link unresolved interventions across cycles and retain their updates separately from the assessment. [Transition and reporting requirements](01-functional.md#fr-05-monitoring-and-development)
