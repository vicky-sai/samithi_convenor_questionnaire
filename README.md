# Samithi Development Framework

Sri Sathya Sai Seva Organisations, India · National IT demonstration

[Open the portal](https://samithiconvenorquestionnaire.vercel.app/)

## Team update · 4 December 2026

- Convenors and Bhajan Mandali convenors can use the V1.3 questionnaire on a phone. Each card saves to the database and a returning convenor can resume or view a submission receipt.
- The questionnaire contains 32 profile cards, 91 questions across nine developmental pillars and four reflections. The visible count depends on earlier responses. The V1.1 amendment removes OD-06 and retains OD-13.
- District Presidents see a card per unit with progress, submission status and details flagged for correction. State and national users can filter district summaries. Permissions govern individual responses, dashboard access and export separately.
- Administrators can prepare changes, preview the form, publish a version and restore a previous version into a new draft. Each form keeps its original published content and source snapshot. An authorised reviewer can reopen a submission with a reason and inspect its previous revision.
- Sai Connect data and sign-in are simulated. The V1.3 English wording appears where a translation is pending. The next integration inputs are the approved sign-in and data contracts, verified source mappings and reviewed translations.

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
| 9000000110 | Bhajan Mandali convenor |

### Administrator demonstration

Use **9000000107** for configuration, **9000000108** for approval and reopening, or **9000000109** for system administration. On an operator machine with the deployment’s signing secret, generate a short-lived, account-specific code. Enter the number and code through the normal sign-in screen. The same procedure applies to additional accounts created by an administrator.

```sh
npm run access:code -- 9000000109
```

The command reads the server-side SESSION_SECRET from the environment or local .env file. Give the reviewer only the temporary code. Public demo office accounts see synthetic demo units. An operator can create accounts with a role, permissions, jurisdiction, unit category and additional authorised units. A convenor can switch among assigned units.

1. Open **Frameworks** and select Samithi or Bhajan Mandali. Each starts with the supplied baseline and has independent publication history.
2. Add, edit, reorder or deactivate questions, options, subfields, pillars, data points and indicator metadata. Use **Use existing** to copy a definition from another framework. Edit a language’s text and review status. Source mappings support read-only, prefill-and-correct, parallel source/manual values, manual and backend-only fields.
3. Preview the draft, then sign in with publication permission to publish. Existing forms keep their version. Use **Version history** to restore an earlier configuration to draft for review and republication.
4. Under **Submissions**, reopen a submitted unit with a reason. Authorised users can inspect the submitted revision in the unit’s response history. Administrative changes are recorded under **Audit history**.

## Run and deploy

Use Node.js 22.13 or later. The Vite development and preview servers mount the same API handler as Vercel.

```sh
npm ci
npm test
npm run dev
```

For a local database-free setup, leave the three PostgreSQL URL variables unset. The API creates a SQLite database in .local/samithi.sqlite. DEMO_DB_DIR changes the location. Set a server-only SESSION_SECRET of at least 32 characters to use the operator-code workflow. When using Neon, the API requires the signing secret. The automated tests use their own temporary SQLite database.

```sh
npm run build
npm run preview
```

The existing Vercel project is connected to vicky-sai/samithi_convenor_questionnaire on main. The framework preset is Vite, build command is npm run build and the output directory is dist. The API is deployed from api/portal.js. Configure these variables in the deployment environment and deploy the new commit.

| Server variable | Purpose |
| --- | --- |
| SAMITHI_CONVENOR_QUESTIONNAIRE_DATABASE_URL | Project-specific pooled Neon PostgreSQL URL. The server also accepts DATABASE_URL or POSTGRES_URL as fallbacks. |
| SESSION_SECRET | Signs HttpOnly sessions, five-minute sign-in challenges and operator demo codes. Generate a value with openssl rand -hex 32. |

The first database-backed request creates the SDF tables and seeds the demo. The database role needs table creation, selection, insertion and update privileges. Keep real secrets in Vercel or in the ignored local .env file. Check the **Ready** deployment for the pushed commit and sign in as a synthetic reviewer to confirm the function can read Neon.

## Storage and source provenance

| Table | Contents |
| --- | --- |
| sdf_accounts | Account, jurisdiction, unit access, grants and account-change audit |
| sdf_frameworks | Category, current draft, draft revision, publication pointer and framework audit |
| sdf_versions | Immutable questionnaire catalogue keyed by framework and publication version |
| sdf_forms | Unit, bound framework version, reference period, source snapshot, labelled answers, verification, revision history, save timestamps and has_submitted |

Response keys are stable question, option and field IDs. The API checks role, unit scope, display conditions and revision numbers before saving. A revision conflict prevents simultaneous edits from overwriting one another. Final submission freezes the responses. Reopening archives the prior answers and original source snapshot. Old demo rows with mock question IDs are retained in their original tables and kept out of V1.3 reports.

The demo source is consolidated per unit and reporting period. It stores the retrieval time, field availability and original values alongside the convenor’s responses. Corrections carry the actor and last edit time. The signed-in browser receives displayed source mappings and the visibility results it needs. Published master definitions apply to newly started forms. The approved Sai Connect contract and operational integration are pending.

## Implementation

- src/data/v13-profile.json and src/data/v13-pillars.json contain the imported definitions. src/framework.js implements input validation, display conditions and progress.
- src/Assessment.jsx and src/Fields.jsx render the convenor flow. src/RegionalReport.jsx contains office-bearer cards. src/FrameworkAdmin.jsx contains the configuration and administration workspace.
- server/portal.js handles sign-in. server/workspace.js enforces permissions, versions, submissions and scope. server/store.js supports SQLite and Neon.
- public/media/SOURCES.md records the centenary greeting artwork sources.
