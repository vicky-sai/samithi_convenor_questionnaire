# Functional requirements

> Historical requirements and planning notes. Check current delivery status in the [portal handover](../context_dum/README.md).

The current release covers questionnaire capture, configuration and scoped monitoring. Store indicator settings as metadata. Completion measures how much of the form has been answered. Rule execution and simulation, grades, developmental findings, intervention tracking and category transition are later requirements. They depend on approved policy. The portal uses MySQL and its existing entity tables as the system of record. [Release scope](08-decisions.md#scope-and-environment-recorded-during-the-database-review) · [Portal and storage](../../README.md)

## FR-01 Admin configuration

Provide searchable masters with create/edit/reorder/activate/deactivate/clone/preview/audit. Shared stable definitions for categories, frameworks, pillars, sections, questions, fields, options, indicators, data points, findings and recommendations. Per-framework version mappings independently control activation, applicability, source policy, classification, criticality, grade inclusion and display order. New pillars must appear dynamically in renderer, rules and reports. Draft → validate → simulate → approve → publish. Published definitions immutable; referenced definitions never deleted. Publication rejects dangling references, invalid types, cycles, unresolved rule conflicts and required missing translations.

- Default the admin framework selector to Samithi. Samithi and Bhajan Mandali share definitions and have independently published mappings. The admin selection applies to the editing workspace. Each convenor receives the framework bound to their unit and cycle.
- Use one **Questions / Indicators** inventory. A convenor-facing question is an indicator with a response type. Edit its wording, answer choices and indicator settings on the same stable entity. Existing evidence-only indicators remain available in the inventory.
- Configure question and option activation separately. A field can feed several indicators, an indicator can have several independently enabled inputs, and a question can be information-only. Indicators may use source data alone. Store classification, criticality, evaluation, pillar inclusion, overall inclusion and findings inclusion independently.
- Editors prepare drafts and preview each category. Publication requires the appropriate approval permission. Restoring an earlier edition creates a new draft. Publication leaves existing cycle bindings intact. Record who changed or approved what and when.
- Offer Essential, Core, Enrichment and Diagnostic classifications. Each indicator input selects its own evidence source. A pillar can be active, receive a grade and still be excluded from the overall grade. Block publication if an active mapping depends on an inactive definition.

## FR-02 Questionnaire

Select framework from pinned cycle unit category. Render Section 0 profile, Section 1 configurable pillars, Section 2 reflections. Preserve source question wording, options, selection limits and applicability. Support single/multi-select, integer, decimal, text, date, boolean, read-only, derived, matrix and repeatable records. Matrices rendered as cards. Stable field/option IDs, not text. Visibility separate from applicability; hidden stale answers retained for audit but excluded from evaluation. Explicit unknown, not applicable and unanswered states; zero is a known number. Required fields validated only when applicable. Exclusive options cannot coexist with substantive ones. Support min/max selections and conditional free text.

- The V1.3-derived catalogue contains 32 profile cards, 91 questions across nine pillars and four reflections. The reflections cover strength, challenge, support needed and an optional practice worth sharing. These counts describe this edition. Render each unit’s applicable subset from its published configuration. [Catalogue and pillar list](../../README.md#questionnaire-and-scope)
- Apply the agreed OD-06 removal and retain OD-13. The V1.3 questionnaire source is in the relational design package. Check IDs, wording and options against the signed V1.3 before a production content import. Overlapping frequencies, duplicate activity capture, the OD-18 input type and evidence for weekly or monthly coverage still need functional approval. [Content decisions](08-decisions.md)
- Conditions may depend on category, source data and preceding answers. Enforce selection limits, including exact counts, on the server. Recalculate progress when applicability changes and keep fixed rows and repeatable entries identifiable across edits.
- Record why an item is inapplicable and exclude it from completion and evaluation denominators.

## FR-03 Profile

Basic identity, establishment, locality; membership parallel Sai Connect/actual/active, senior/youth and gender, Sevadals and trained/DM, BV alumni and trained/untrained gurus; OB appointments, tenure, active/limited/vacant and multiple appointments; BV groups and distinct centres; villages, Vidya Jyoti schools, continuing centres; growth/decline, premises; wing-specific regular and occasional activity cards. Retain source and confirmed values separately. Validate nonnegative counts, active <= actual, subsets only where population/period identical; deduplicate distinct centres. Regular activities default from approved master, conducted flag hides remaining fields if no; frequency, regularity, mode, participation as defined per wing. Occasional activity master or typed fallback, frequency count, participation, beneficiaries and remarks. Do not infer weekly coverage from planned frequency. Education fields follow V1.3, not generic spiritual card.

- Prepopulate available villages, schools and centres for the reference period. Convenors can confirm, correct, add or remove draft entries while preserving the original source. Record the source period, retrieval time and availability. Configure read-only, prefilled, correctable, parallel, manual, backend-only or derived inputs per mapping. On source failure, use the configured fallback. Refreshing a draft must preserve manual corrections. The live Sai Connect sign-in and data contracts await approval. [Source policies](05-integration-security.md)
- For occasional activities, capture the count over the preceding 12 months, the four participation fields and their calculated total. Record beneficiaries where relevant and allow remarks. Regular education cards distinguish Bal Vikas groups I–III and additional activities, with boys’ and girls’ participation. Permit additional wing activities.
- Fetch linked Sai Connect evidence on the server for the authorised unit and reference period. Reuse it across fields and indicators. Distinguish a failed retrieval from a successful retrieval with a missing value or a recorded zero.

## FR-04 Convenor experience

Mobile first, one logical question/card per screen, bright soothing palette, meaningful icons, accessible controls, back/next, section navigation, progress based on applicable required inputs, autosave with visible saving/saved/error status, resume across devices, language switch preserving IDs and answers, consolidated review and explicit final submit. Server authoritative; optimistic concurrency prevents lost edits. No horizontal tables. No self-assigned grades or technical scoring by default.

- Welcome the convenor with the centenary greeting and language choice. Background music defaults on, fades in and out, peaks at 18% playback volume and has a mute control. After sign-in, show the authorised state, district and unit for confirmation. Flag discrepancies for district review and allow the authorised convenor to continue. Unregistered users receive an eligibility message.
- Resume at the next unanswered applicable card. Preserve entries when navigating back or changing language. Show save failures and conflicting revisions before the user proceeds as though an edit were saved.
- Validate final submission on the server. Repeated submission must produce one frozen revision with the responses, source evidence, reference period and published framework version. Show a receipt. An authorised reviewer can reopen with a reason, creating a new editable revision and preserving the original in history. [Assessment lifecycle](02-lifecycle.md)
- Resolve permitted units and actions from the signed-in user’s current appointments and grants. Enforce them on every request, including draft saves and submission. An expired session requires sign-in before resuming the saved draft. [Access requirements](05-integration-security.md)

## FR-05 Monitoring and development

District/state/national read-only scoped dashboards: coverage, status, grades by category/cycle, individual assessments where permitted, strengths, gaps, support needs, transition candidates, intervention progress, exports. No competitive ranking. Separate rights for result/response/export visibility. Findings can arise independently of grades; store trigger, evidence, recommendation, priority, responsible level, timeframe. Track interventions and updates separately; carry unresolved actions forward by link, not duplicate. Compare compatible periods/definitions; mark gaps and category changes. Grade A in Bhajan Mandali not equivalent to A in Samithi.

- **Current monitoring.** Show each selected unit, including those yet to start. District Presidents see unit cards with convenor, progress, submission status and roster correction flags. State and national viewers can drill into authorised districts. Scope dashboard access, individual responses, history and exports on the server using current grants and the cycle hierarchy. Monitoring access is read-only.
- **Later evaluation.** Approved rules resolve indicators first, then eligible pillar grades, then the overall grade including designated direct indicators. Use category-specific A/B/C criteria without numerical scores or averaging. Show ungraded, inapplicable and pending outcomes distinctly. Where missing evidence could change a grade, keep it pending. Retain the evidence, rule version and explanation. Authorised reassessment creates a separate result. [Rule semantics](03-rules.md)
- **Later support and transition.** Track positive practices as well as support needs. Require a separate permission to update interventions. A transition flag initiates review. The competent authority verifies target-category recognition requirements and records its decision, reason and effective date. A mid-cycle category change is flagged and the assessment keeps its pinned category. [Transition and history](02-lifecycle.md#category-transition)

## FR-06 UI acceptance

Both portals use responsive cards, no horizontal table layouts; admin desktop optimized with progressive disclosure, search, nested rule editor, preview and simulation. Keyboard navigation, visible focus, contrast, Unicode, screen-reader labels and meaningful error messages. Test small mobile viewport and desktop. Reference HTML sections 2–19 provide detailed requirements and illustrations; implement all normative prose, not demo layout.

Verify keyboard-only navigation, long translated labels, conditional and repeatable cards, and visible save, conflict and submission feedback. Exercise both category frameworks. Use the [acceptance tests](07-delivery-tests.md#acceptance-tests-minimum) for the features in each delivery and the developer specification (`SDF_Developer_Specification_V1_1.html`, not included in this handover copy) for detailed behaviour.

## FR-07 Assessment cycles

Configure each cycle’s reference period, entry window, time zone, participating units and one published framework per included category. Preview and reconcile the SQL-loaded organisational snapshot before opening. Reject duplicate units, missing parents, hierarchy cycles and missing category bindings. Lock the approved hierarchy and bindings at opening.

In a draft cycle, select all published master questions for a category or include them by profile section, pillar or individual question. New questions must first be published in the master. Active response options start included and can be disabled per category. Indicator settings can be copied across categories that share a question or adjusted independently. Opening fixes these choices for the cycle.

Maintain one assessment per selected unit per cycle. Enforce the entry window on the server. Closing stops ordinary edits and preserves review access. Carry forward only approved fields with provenance and convenor reconfirmation. Use the stable unit ID or approved crosswalk to link history across cycles. [Cycle and snapshot requirements](02-lifecycle.md)

## FR-08 Languages and translations

The database, questionnaire and language selectors support exactly 12 languages (English, Hindi, Tamil, Telugu, Kannada, Malayalam, Odia, Marathi, Gujarati, Bengali, Punjabi and Nepali). Serve versioned translations from MySQL by stable key and locale. The convenor form, admin preview and authorised response view use the same questionnaire wording. Preserve free-text answers verbatim.

Track draft, review, approval and publication for translations. Flag missing or stale wording when the source changes. Validate keys and placeholders before applying an import and reject the whole import on error. A missing required translation blocks publication unless an approved fallback permits it. Identify fallback text and preserve the wording used for historical forms. [Translation workflow](04-translations.md)

Give translators and reviewers separate permissions. Include interface labels, help, validation messages and activity names in translation review. Display dates and numbers in the chosen locale while preserving their stored values.
