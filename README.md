# Samithi Development Framework

Sri Sathya Sai Seva Organisations, India · National IT demonstration

[Open the portal](https://samithiconvenorquestionnaire.vercel.app/)

## Team update · 5 December 2026

- Convenors and Bhajana Mandali convenors can use the V1.3 questionnaire on a phone. Each card saves to the database and a returning convenor can resume or view a submission receipt.
- The questionnaire contains 32 profile cards, 91 questions across nine developmental pillars and four reflections. The visible count depends on earlier responses. The V1.1 amendment removes OD-06 and retains OD-13.
- District Presidents see a card per unit with progress, submission status and details flagged for correction. State and national users can filter district summaries. Permissions govern individual responses, dashboard access and export separately.
- Administrators can prepare changes, preview the form, publish a version and restore a previous version into a new draft. Each form keeps its original published content and source snapshot. An authorised reviewer can reopen a submission with a reason and inspect its previous revision.
- Pillars use a numbered heading such as **P1: Functional Vibrancy**. Administrators can assign questions and pillars to either unit category or both, switch them on or off, and delete questions from a category draft. Publish each changed category to apply it to new forms.
- The indicator master records classifications, criticality and independent evaluation and inclusion settings. Each question–indicator link has its own source selection and active setting. Indicators can also draw solely on source data.
- Sai Connect data and sign-in are simulated. The 127 V1.3 questions, answer choices, grouped fields, help text and pillar names are available in English and all 22 scheduled Indian languages. The regional-language wording starts as a machine-translated draft for review by the language teams. The next integration inputs are the approved sign-in and data contracts, verified source mappings and reviewed translations.

## Questionnaire languages

- Choose the form language at sign-in or switch languages while completing a card. Saved answers use stable identifiers. The same translated wording is available in the administrator preview and the District President’s response view.
- In **Questions → Edit → Editing language**, administrators can read the draft translation, replace the wording, and set its review status. New wording can be saved as a draft. Publishing checks every active question, option and subfield in the applicable sections and identifies any missing languages.
- Neon stores the shared wording in `sdf_question_languages`. The application fetches one language at a time. Framework-specific translations take precedence. Existing V1.3 forms can use the shared translations without changing their question IDs or submitted responses.
- Drafts were generated offline with the English-to-Indic IndicTrans2 model. National IT can coordinate native-speaker review, particularly for Sai Organisation terminology and response scales. [IndicTrans2](https://github.com/AI4Bharat/IndicTrans2) · [Model checkpoint](https://huggingface.co/adalat-ai/ct2-rotary-indictrans2-en-indic-dist-200M)

## Questionnaire and scope

The Word questionnaire provides the content. Sections 01–10 of Developer Specification V1.1 inform the implementation, subject to National IT’s explicit scope. The release covers convenor capture, configuration and review. The rule engine, indicator evaluation, gradation and periodic support are excluded. A completion percentage measures form completion. Each published configuration has one reference period.

| Section | What the convenor records |
| --- | --- |
| Unit profile | Identity, membership, Sevadal, Bal Vikas, office bearers, villages, schools, service centres, growth and continuity, premises, regular and occasional wing activities |
| Nine pillars | Functional Vibrancy; Member Participation and Engagement; Spiritual Orientation and Samithi Culture; Leadership and Collective Functioning; Youth Engagement and Sustainability; Societal Connect and Impact; Planning and Organisational Discipline; Planning Autonomy and Local Initiative; Financial Discipline |
| Reflections | Strength, challenge, support needed and an optional practice worth sharing |

Some document items share a card. For example, YS-07a contains six youth counts, and MP-09 preserves the two Centenary years. Office positions and other fixed rows retain their identities. Configurable questions support multi-select limits, exclusive answers, extra details, repeatable records, conditional subfields, explicit unknowns, calculated totals and subset validation. Blank counts, unknown counts and zero have distinct meanings.

## Try the demo

These shared synthetic accounts use **123456** at the OTP prompt. They retain changes between visits. The sign-in screen includes a demo guide.

| Contact | Initial scenario |
| --- | --- |
| 9000000100 | Unregistered |
| 9000000101 | New Samithi convenor |
| 9000000102 | Partially filled Samithi form |
| 9000000103 | Submitted form and receipt |
| 9000000104 | District President |
| 9000000105 | State office |
| 9000000106 | National office |
| 9000000110 | Bhajana Mandali convenor |

### Administrator demonstration

For system administration, set `ADMIN_PASSWORD` in the ignored local `.env` file and in the Vercel project environments that need administrator sign-in. Start the local portal with `npm run dev:local` and open the address printed by Vite. Choose your language, enter **9000000109**, select **Continue**, then enter the password and select **Sign in**. Restart the local server after changing the password.

The configuration editor (**9000000107**), approver (**9000000108**) and additional managed accounts use an account-specific temporary code. For example, generate an editor code with `npm run access:code -- 9000000107`. This command reads the server-side SESSION_SECRET from the environment or local .env file. Public demo office accounts see synthetic demo units. An operator can create accounts with a role, permissions, jurisdiction, unit category and additional authorised units. A convenor can switch among assigned units.

1. Open **Frameworks** and select Samithi or Bhajana Mandali. Each starts with the supplied baseline and has independent publication history.
2. Add, edit, reorder or deactivate questions, options, subfields, pillars, data points and indicator metadata. Use **Use existing** to copy a definition from another framework. Edit a language’s text and review status. Source mappings support read-only, prefill-and-correct, parallel source/manual values, manual and backend-only fields.
3. Preview the draft, then sign in with publication permission to publish. Existing forms keep their version. Use **Version history** to restore an earlier configuration to draft for review and republication.
4. Under **Submissions**, reopen a submitted unit with a reason. Authorised users can inspect the submitted revision in the unit’s response history. Administrative changes are recorded under **Audit history**.

### Indicator and question controls

Under **Administration → Frameworks → Indicators**, edit an indicator to set its active switch, illustrative frequency, assessment flag, criticality and inclusion settings. Turning on **Include in pillar gradation** also selects **Include directly in overall gradation**. An editor can then clear direct overall inclusion independently. Developmental findings have a separate inclusion flag. These settings are stored with the framework version for future interpretation.

Under **Questions → Edit → Response type**, choose **Radio buttons (single select)**, **Dropdown (single select)** or **Multi-select (checkboxes)**. Radio buttons and dropdowns both save a single option ID. Multi-select saves a list of IDs. Existing single-select questions keep their automatic layout until edited. Preview the draft and publish it to make its controls available to forms using that version.

## Run and deploy

Use Node.js 22.13 or later. The Vite development and preview servers mount the same API handler as Vercel.

```sh
npm ci
npm test
npm run dev
```

Both local development commands use the configured Neon database. Edits are visible to other instances using the same database and branch. Use a separate Neon development branch for isolated editing. The test suite runs the PostgreSQL schema and queries against an isolated, in-memory PostgreSQL test instance.

```sh
npm run build
npm run preview
```

The existing Vercel project is connected to vicky-sai/samithi_convenor_questionnaire on main. The framework preset is Vite, build command is npm run build and the output directory is dist. The API is deployed from api/portal.js. Configure these variables in the deployment environment and deploy the new commit.

| Server variable | Purpose |
| --- | --- |
| SAMITHI_CONVENOR_QUESTIONNAIRE_DATABASE_URL | Project-specific pooled Neon PostgreSQL URL. The server also accepts DATABASE_URL or POSTGRES_URL as fallbacks. |
| ADMIN_PASSWORD | Password for system administrator 9000000109. |
| SESSION_SECRET | Signs HttpOnly sessions, five-minute sign-in challenges and operator demo codes. Generate a value with openssl rand -hex 32. |

The first database-backed request creates the SDF tables and seeds the demo. The database role needs table creation, selection, insertion update and delete privileges. Keep real secrets in Vercel or in the ignored local .env file. Check the **Ready** deployment for the pushed commit and sign in as a synthetic reviewer to confirm the function can read Neon.

## Storage and source provenance

| Table | Contents |
| --- | --- |
| sdf_question_languages | Shared V1.3 question and answer wording for each questionnaire language |
| sdf_accounts | Account, jurisdiction, unit access, grants and account-change audit |
| sdf_frameworks | Category, current draft, draft revision, publication pointer and framework audit |
| sdf_versions | Immutable questionnaire catalogue keyed by framework and publication version |
| sdf_sections and sdf_questions | Ordered pillar and question definitions per category and version, with independent active and applicable flags. Version zero is the editable draft. |
| sdf_indicator_classes | Essential (E), Core (C), Enrichment (EN) and Diagnostic (D), with their definitions. |
| sdf_indicators | Stable code, description, pillar and framework, classification, criticality, conditions, source data points, formula, outcome rules, status, evaluation and inclusion, findings and responsibility. Formula and outcome text are stored for review. |
| sdf_indicator_questions | Many-to-many links. Each link selects an entire response or a field, its original, manual, confirmed or derived value, and its own active flag. A source-only indicator can have zero links. |
| sdf_migrations | Records completed schema and catalogue backfills. |
| sdf_forms | Unit, bound framework version, reference period, source snapshot, labelled answers, verification, revision history, save timestamps and has_submitted |

On upgrade, the server backfills the existing drafts and published editions in a transaction. Questionnaire reads use the versioned database rows. Deleting a question requires removing its dependencies from the draft first. Existing forms keep their original edition.

Response keys are stable question, option and field IDs. The API checks role, unit scope, display conditions and revision numbers before saving. A revision conflict prevents simultaneous edits from overwriting one another. Final submission freezes the responses. Reopening archives the prior answers and original source snapshot. Old demo rows with mock question IDs are retained in their original tables and kept out of V1.3 reports.

The demo source is consolidated per unit and reporting period. It stores the retrieval time, field availability and original values alongside the convenor’s responses. Corrections carry the actor and last edit time. The signed-in browser receives displayed source mappings and the visibility results it needs. Published master definitions apply to newly started forms. The approved Sai Connect contract and operational integration are pending.

## Implementation

- src/data/v13-profile.json and src/data/v13-pillars.json contain the imported definitions. src/framework.js implements input validation, display conditions and progress.
- src/Assessment.jsx and src/Fields.jsx render the convenor flow. src/RegionalReport.jsx contains office-bearer cards. src/FrameworkAdmin.jsx contains the configuration and administration workspace.
- server/portal.js handles sign-in. server/workspace.js enforces permissions, versions, submissions and scope. server/store.js and server/catalog-store.js persist data to Neon PostgreSQL.
- public/media/SOURCES.md records the centenary greeting artwork sources.

## Assessment cycles

In **Administration → Assessment cycles**, choose **Add cycle**, enter a name and the reference dates, and select the published questionnaire version for each participating category. A cycle can cover Samithi, Bhajana Mandali or both. Save it as a draft while preparing it, then set it to **Open**. Optional opening and closing dates limit data entry to those calendar days, inclusive, in India time.

Each unit has a separate form in each cycle. A new cycle starts with its own source snapshot. Convenor answers, progress and submission status stay with the cycle in which they were recorded. After opening a cycle, its reference dates and questionnaire versions are fixed. Closing it preserves the responses for review. The cycle selector also scopes DP cards, submission history and exports.

Neon stores cycle names, reference periods, submission windows and status in `sdf_cycles`, category/version bindings in `sdf_cycle_frameworks`, and administrator changes in `sdf_cycle_audit`. The migration assigns existing forms to **Initial assessment cycle** and preserves their original source periods, versions and responses.
