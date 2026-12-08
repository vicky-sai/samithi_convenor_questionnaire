# Samithi Development Framework

Sri Sathya Sai Seva Organisations, India · National IT demonstration

[Open the portal](https://samithiconvenorquestionnaire.vercel.app/)

## Team update · 5 December 2026

- Convenors and Bhajana Mandali convenors can use the V1.3 questionnaire on a phone. Each card saves to the database and a returning convenor can resume or view a submission receipt.
- The questionnaire contains 32 profile cards, 92 questions across nine developmental pillars and four reflections. The visible count depends on earlier responses. OD-06 covers advance notice and OD-13 covers reporting timeliness.
- District, state and national office users can select an assessment cycle to see its reporting dates and status.
- Administrators can prepare changes, preview the form, publish a version and restore a previous version into a new draft. Each form keeps its original published content and source snapshot. An authorised reviewer can reopen a submission with a reason and inspect its previous revision.
- Pillars use a numbered heading such as **P1: Functional Vibrancy**. Administrators can assign questions and pillars to either unit category or both, switch them on or off, and delete questions from a category draft. Publish each changed category to apply it to new forms.
- Questions / Indicators is one inventory. Each response-bearing indicator has one stable ID for its wording, answer choices, responses and configuration. Additional evidence inputs have independent source and activation settings.
- Public demonstration accounts use synthetic unit data and demo sign-in. Managed convenors use their assigned Sai Connect unit. Questionnaire text, answer choices, grouped fields, help text and pillar names are available in English, Hindi, Tamil, Telugu, Kannada, Malayalam, Odia, Marathi, Gujarati, Bengali, Punjabi and Nepali. Regional wording starts as a machine-translated draft for review.

## Questionnaire languages

- Choose the form language at sign-in or switch languages while completing a card. Saved answers use stable identifiers. The same translated wording is available in the administrator preview.
- Administrators write sections, questions, answer choices and help in English. In **Translation**, filter by language and choose **Missing translation** or **English changed**. System administrators with configuration access can edit every regional language in Translation. Translators can edit and mark phrases reviewed in their assigned languages. An account with publication permission approves the reviewed phrase under **Frameworks → Translation**. Editing the English original sends that phrase back for review across all regional languages.
- **Translation** displays a searchable list beside the phrase editor. Search the item list by wording, code or pillar and select an item to see its English original and regional wording. **Needs attention** groups missing translations and changed English, including section labels, answer choices and data points.
- MySQL stores each translation under its key, locale and release in `translation_entry`. The application fetches one language at a time. Framework-specific translations take precedence. Existing V1.3 forms can use the shared translations without changing their question IDs or submitted responses.
- Drafts were generated offline with the English-to-Indic IndicTrans2 model. National IT can coordinate native-speaker review, particularly for Sai Organisation terminology and response scales. [IndicTrans2](https://github.com/AI4Bharat/IndicTrans2) · [Model checkpoint](https://huggingface.co/adalat-ai/ct2-rotary-indictrans2-en-indic-dist-200M)

## Questionnaire and scope

The Word questionnaire provides the content. Sections 01–10 of Developer Specification V1.1 inform the implementation, subject to National IT’s explicit scope. The release covers convenor capture, configuration and review. Level 1 question assessment runs separately after submissions close. Pillar and overall gradation and periodic support are outside this release. A completion percentage measures form completion. Each published configuration has one reference period.

| Section | What the convenor records |
| --- | --- |
| Unit profile | Identity, membership, Sevadal, Bal Vikas, office bearers, villages, schools, service centres, growth and continuity, premises, regular and occasional wing activities |
| Nine pillars | Functional Vibrancy; Member Participation and Engagement; Spiritual Orientation and Samithi Culture; Leadership and Collective Functioning; Youth Engagement and Sustainability; Societal Connect and Impact; Planning and Organisational Discipline; Planning Autonomy and Local Initiative; Financial Discipline |
| Reflections | Strength, challenge, support needed and an optional practice worth sharing |

Some document items share a card. For example, YS-07a contains six youth counts, and MP-09 preserves the two Centenary years. Office positions and other fixed rows retain their identities. Configurable questions support multi-select limits, exclusive answers, extra details, repeatable records, conditional subfields, explicit unknowns, calculated totals and subset validation. Blank counts, unknown counts and zero have distinct meanings.

## Sai Connect user access

Under **Administration → User access → Add access rule**, choose the administrative level and select one or more assignments. National, state and district assignments can view submissions and the tracker. Samithi / Bhajan Mandali assignments grant questionnaire entry and submission. After submitting, members can select **View submitted responses** on their receipt, including when they return to a submitted cycle. A convenor who also holds a district viewing role can fill for their own unit and track submissions in their district. Review rules apply only to sample identities. Administrators can edit or deactivate rules and inspect the rule history.

In **Add access rule** and **Edit**, the portal fetches designations and custom roles directly from Sai Connect using `GET /api/v1/access/roles?adminLevelID=…`. The IDs are 1 for Samithi / Bhajan Mandali, 2 for District, 3 for State and 4 for National. Saving validates each selected ID and assignment type against that level’s current catalogue. Production uses the live catalogue. An isolated demo environment can explicitly select its sample catalogue with `SAICONNECT_ROLES_LIVE=false`. SDF matches the typed assignment ID and level against the validated member, then follows the current hierarchy to eligible units. The tracker includes unfinished assessments. History shows frozen submissions by cycle with their original locations. When a unit moves, its history follows its current jurisdiction.

Create an admin role with the required features, then assign one or more roles to a profile identified by a digits-only Sai Connect ID. The role editor shows the actions and scope of each permission. The profile editor combines the permissions of all selected roles and lists each permission once. Access changes apply to the next request. A person with several assignments can switch workspaces or questionnaire units.

Admin profiles sign in by registered mobile or six-digit Sai Connect ID using the configured admin password. Admin profile authentication and permissions are managed within SDF. Member validation and OTP apply to questionnaire and submission-viewer access.

When adding or changing a permission, update its group, label, actions and scope in `src/data/permissions.js` alongside its server checks. Set `adminRole: true` for permissions that delegated administrators can receive. The role editor, profile preview and server allowlist read that catalogue. Local account choices follow the role restrictions in `src/data/roles.js`.

In review mode, tick **Test Sai Connect access with a demo account** and use the existing demo code. Use **9000000101** for the convenor, **9000000104** for the district, **9000000105** for the state and **9000000106** for national access. Their numeric review IDs are **101**, **104**, **105** and **106**. These accounts use sample snapshots. Open a sample cycle covering the unit and submit its questionnaire to see history. Use the existing super-admin login to manage rules and create the first real admin profile.

The shared review portal includes **Access review · 2024** and **Access review · 2025**, two synthetic reporting rounds with five published questions each. Use **106** to compare both states, **105** for West Bengal and **104** for Kolkata. **102** can switch between the Malleswaram questionnaire and the Bengaluru Urban submission list. **103** can complete the open Shibpur draft. The **Demo guide** offers these IDs at sign-in.

To populate these examples on a database already provisioned for sample organisational captures, run `node --env-file=.env scripts/seed-access-review.js`. It uses the published V1 framework, creates dedicated historical cycles and preserves existing reviewer edits on rerun.

### Live OTP integration

For a real member, the portal calls `GET /api/v1/validate-user?userId=…` with the service credential. It accepts six-digit Sai Connect IDs and ten-digit mobile numbers, including a leading +91. The returned identifier must match the lookup. Only a designation or other role with an active matching SDF rule and administrative level can start OTP verification.

In pre-production review mode with the live assignment catalogue and no SMS paths, an administrator with **Manage accounts and access** can use **User access → Sai Connect access rules → Issue member sign-in code**. Enter the member’s ID or registered mobile and share the six-digit code privately with that member. They enter their identifier and the code at sign-in. Each code lasts 10 minutes and works once. Five unsuccessful attempts exhaust it. Reissuing replaces the previous code. Issuance is audited. Admins use their existing sign-in.

Configure `SAICONNECT_OTP_SEND_PATH` and `SAICONNECT_OTP_VERIFY_PATH` for the SMS provider. The adapter sends the verified Sai Connect ID and registered mobile, plus MemberID when supplied. It expects a challenge reference from the send endpoint and a positive verification for the same challenge and Sai Connect ID. SMS sign-in requires both endpoints. Set `SAICONNECT_AUTH_MODE=otp` to disable the sample login routes.

After OTP, members with several eligible assignments choose a role and jurisdiction. The portal revalidates the member and checks the selected assignment on each scoped request. Viewers resolve their assigned jurisdiction through `/api/v1/organisation/orgsnapshot` with both active and inactive organisations. The tracker shows units covered by each cycle. Convenors go directly to the questionnaire using their validated unit assignment and the confirmed cycle coverage. New live captures use `?status=1`.

## Try the demo

In a database provisioned with the demonstration roster, these synthetic accounts use **123456** at the OTP prompt. They retain changes between visits. The sign-in screen includes a demo guide.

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

The configuration editor (**9000000107**), approver (**9000000108**) and other managed accounts except translators use an account-specific temporary code. For example, generate an editor code with `npm run access:code -- 9000000107`. This command reads the server-side SESSION_SECRET from the environment or local .env file. Public demo office accounts see synthetic demo units. An operator can create accounts with a role, permissions, jurisdiction, unit category and additional authorised units. A convenor can switch among assigned units.

In **User access → Admin roles**, grant **Edit translations** once. In **Admin profiles**, use **Add a role** to assign one or more roles. Select translation languages once for the person, even if several roles grant **Edit translations**. Expand **Combined permissions** to review the actions and scope. Each person can have different languages for the same role. Translation access combines their active grants and is checked on each request. Run `npm run db:translation-scope` before deployment to preserve existing assignments in MariaDB.

To give a local translator access, open **Administration → Accounts → Add account**, enter their registered mobile number and name, choose **Translator**, and select one or more regional languages. Translation uses these language assignments immediately. They sign in with that number and the existing `ADMIN_PASSWORD`. Their account can edit regional wording and review status. Publishing, English authoring and account management stay with their respective roles. The shared password also works with the system administrator’s number.

1. Open **Frameworks** to edit the shared master. **Framework version or draft** switches between named working drafts, the active publication and earlier editions. Published editions open read-only. **Version summary** shows the counts for each edition.
2. Add, edit, reorder or deactivate questions, options, subfields, pillars, data points and indicator metadata. In **Questions / Indicators**, **Use existing** opens a copy of an item from the working master. Choose a destination with the section filter before copying, or keep the source section. Choose **Review item**, check the suggested indicator number and copied English wording, answers and settings, then choose **Save draft**. The copy has its own identity and translation review history. Use **Translation** to read the regional wording. Expand a pillar or section in Questions / Indicators to see its items. Search and filters open matching groups. For a new section or pillar, enter its **Section abbreviation** (for example, OD). Choose a section or pillar before adding an indicator. In its editor, the prefix is fixed and the **Indicator number** can be edited. For example, enter **04** beside **OD-**. MySQL reserves each assigned number across frameworks. Renumbering a draft keeps its responses and evidence linked to the same entity. Published editions retain their original numbering. The Questions column in Sections and pillars counts the questions assigned to each one.
3. Choose **Use for a draft** on a published edition or working draft. **Create a new working draft** asks for a name and opens a separate copy. **Replace an existing working draft** asks which draft to overwrite and retains its name. Use **Rename draft** to change the selected working copy’s name. **Discard draft** permanently removes the selected working copy after you confirm the discard and returns you to the active published version. Saves and translation reviews apply to the selected draft. Publishing makes that draft the next active version and keeps the other drafts available. Existing forms and assessment cycles keep their assigned versions.
4. Open **View Submissions** for a cycle under **Assessment cycles** or **Submissions**. During the submission window, authorised admins can choose **Reopen submissions**, select individual units or all matching submissions, and confirm one reason for the selection. Previous submitted revisions remain available in the unit’s response history. Administrative changes are recorded under **Change history**.

### Indicator and question controls

Under **Administration → Frameworks → Questions / Indicators**, choose **Add indicator** or edit an existing item. Use **Details** for wording and question status, **Answers** for response choices and display rules, and **Assessment** for scoring and linked evidence. For indicators based only on existing evidence, the tabs are **Details**, **Assessment** and **Evidence**. Turning on **Use in the pillar grade** also selects **Use directly in the overall grade**. An editor can then clear direct overall inclusion independently. Developmental findings have a separate inclusion flag. New indicator settings enable assessment, grading, support needs and results by default. Critical indicator starts off. Saving a draft preserves the choices for that framework version.

In **Details**, edit the English question, explanatory notes and answer instructions. Use **Active in this framework** to control visibility. In **Answers**, set **Required**, edit or add answer choices, and use **Choice settings → Active** to retire a single choice. Use the arrow buttons next to a question or choice to set its display order. Publish the draft when ready. Existing cycles and historical responses use their pinned wording, translations, choices and order.

Publish a master question once. In **Assessment cycles**, each participating category can use its own master version, indicator settings and enabled answer choices.

Under **Questions / Indicators → Edit → Answers → How should people answer?**, choose **Single select** to show choices side by side or in a stack, **Dropdown** for a compact list, or **Multi select** to allow several answers. For **Multi select**, set the minimum, the maximum, or both. A maximum of 2 allows up to two choices. A minimum and maximum of 3 requires exactly three. A minimum of 2 requires at least two. Leave both blank to allow all applicable choices. Preview the draft and publish it to make its controls available to forms using that version.

### Level 1 question assessment

Install or update the assessment tables on the intended MariaDB database with `npm run db:question-assessment` before deploying this feature. The installer is repeatable and uses the configured MariaDB connection.

In a working framework draft, open **Edit indicator → Assessment**, enable **Assess this indicator** and use **Fulfilment rules**. Choose the evidence to assess. Map each single-choice answer to an outcome, configure qualifying option sets for multiple selections, or compare a value with a threshold or range. For multi-select and value rules, define **Fulfilled**, optionally define **Partially fulfilled**, and choose an explicit **Not fulfilled** condition or a fallback for known evidence. New rules flag overlapping matches unless the administrator selects first-match order. **Test this question** runs sample evidence through the same evaluator as the manual assessment. Applicability exclusions and insufficient evidence have separate outcomes. Publish the reviewed edition and select it for the cycle. Under **Questions and settings → Settings**, a draft cycle can customise the rules for its category. Opening the cycle freezes the effective settings.

In the question editor, **Details → Assess this indicator** enables the Assessment tab. **Answers → Preview answer** opens a separate working copy of the answer controls with sample inputs. In a draft cycle, **Questions and settings → Settings** overrides “I don’t know” and “Not applicable” for that question and category. The master supplies the defaults.

Format and upper limits are checked during entry and on the server when saving an answer. Next checks completeness of the current field or question. Previous allows returning to earlier fields with required responses outstanding. Submission checks every applicable question again. Clearing an answer removes the manual response and its edit provenance while preserving read-only source data and configured roster positions.

Administrative **Download Excel** exports the selected frozen revision. **Download all submissions (Excel)** exports the latest submitted revision for every authorised unit in the cycle, including a unit with a subsequently reopened draft. The questionnaire, pillar and overall sheets use recorded outcomes and explanations. A delegated role can grant **Download submission workbooks** within the user’s Sai Connect viewing jurisdiction.

The portal records idempotency keys for submission, publication, manual assessment and snapshot captures, links and generations. Each receipt is keyed by actor, operation and intent, hashes the request contents and references the committed MariaDB record. The browser retains a pending key across refreshes. Failed transactions roll back their receipt and business writes together. Completed receipts are eligible for bounded cleanup after 90 days during subsequent writes. Deleting a disposable capture leaves its receipt until expiry and replay reports that the result was removed. Assessment revisions and published framework versions retain their own uniqueness constraints.

Submitting a questionnaire freezes the answers. After the cycle closes or its submission deadline passes, an admin with publishing permission can select **Assessment cycles → Run question assessment**. Each click assesses up to five submitted revisions using the frozen rules and evidence. If the portal shows more revisions queued, select the action again to continue. Completed revisions are skipped on subsequent runs.

## Run and deploy

Use Node.js 22.13 or later. The Vite development and preview servers mount the same API handler as Vercel.

```sh
npm ci
npm run dev:local
```

Local development and preview use the remote MariaDB connection configured in the ignored root `.env`. Vercel reads the same server variable names from its deployment environment. Local development requires only the application server and access to the configured database host.

| Server variable | Purpose |
| --- | --- |
| MYSQL_HOST, MYSQL_DATABASE, MYSQL_USER | Database host, schema and login |
| MYSQL_PORT, MYSQL_PASSWORD | TCP port (default 3306) and password |
| MYSQL_SSL_CA | Optional PEM certificate authority for a verified TLS connection |
| ADMIN_PASSWORD | Shared review password for active admin profiles, the system administrator and translators |
| SESSION_SECRET | Signs HttpOnly sessions, sign-in challenges and operator codes |

Apply the relevant schema changes when provisioning or upgrading the configured database. The migration runner verifies the hashes of applied scripts and records each completed statement in `sdf_schema_migration`. The first three scripts are the handover migrations. Migration 004 adds portal metadata to existing entities. Requests use DML permissions. Account provisioning, catalogue imports and unit selection in the cycle snapshot are separate from schema migration. On an unprovisioned database, sign-in is unavailable.

For the integration suite, explicitly set `MYSQL_TEST_HOST` to a disposable MariaDB test server. The tests also accept `MYSQL_TEST_PORT` (3306), `MYSQL_TEST_USER` (root) and `MYSQL_TEST_PASSWORD` (empty). The test login must be able to create and drop databases. Each test file creates a randomly named database, migrates it and removes it on completion.

```sh
npm test
npm run build
npm run preview
```

The Vercel build command is `npm run build`, with output in `dist` and the API in `api/portal.js`. The function runs in Mumbai (`bom1`) alongside the MySQL host in AWS Mumbai (`ap-south-1`). If the database moves, update `regions` in `vercel.json` to keep database round trips local.

## Storage and source provenance

| Entities | Contents |
| --- | --- |
| `framework`, `category`, `framework_version` | Category identity, editable draft and published versions |
| `master_entity`, `version_definition`, `definition_source` | Stable entity IDs, versioned parent/child definitions, display order and source bindings |
| `translation_key`, `translation_entry`, `translation_release` | Versioned questionnaire wording and shared translations |
| `indicator_classification`, `indicator_setting`, `indicator_input` | Indicator settings and individual input links |
| `app_user`, `stable_unit`, `organisation_snapshot` | Portal accounts, unit identity and cycle membership |
| `assessment`, `assessment_revision`, `response`, `source_snapshot` | Pinned version, frozen revisions, answers and original source data |
| `assessment_cycle`, `cycle_framework`, `audit_event` | Cycle windows, category/version bindings and administration history |
| `questionnaire_archive` | Original convenor, assessment and prior-result records from the pre-V1.3 questionnaire |

The portal reconstructs questionnaires from the database rows for each published edition. A unit needs a selected snapshot entry for its cycle and a matching category binding to start an assessment.

Response keys are stable question, option and field IDs. The API checks role, unit scope, display conditions and revision numbers before saving. A revision conflict prevents simultaneous edits from overwriting one another. Final submission freezes the responses. Reopening archives the prior answers and original source snapshot.

Set `SAICONNECT_BASE_URL` and `SAICONNECT_API_KEY` in the server environment, including Vercel Production. The server requests the unit profile using the assessment cycle dates and loads the activity master when a field uses it. Under **Accounts**, assign the numeric **Sai Connect Samithi ID** to each managed convenor. In **Frameworks → Preview**, administrators can load Samithi **3912** to check a mapping without starting an assessment.

To import the schema 1.0 profile mappings into the master draft, run `node --env-file-if-exists=.env scripts/map-sai-connect.js`. The import removes draft data points outside the profile contract and unlinks their answer mappings. Review the catalogue under **Frameworks → Sai Connect Data Points** and use the usual framework publishing workflow. Paths such as `officeBearers[].designationName` select that field from each row in API order.

Choose a Sai Connect data point as the **Answer source** on a question or a nested answer. Its configured location can be a profile response path such as `membershipProfile.gentsYouth`. The portal displays a disabled value and marks an absent value as unavailable. The source snapshot is saved with the assessment. Submitted revisions retain their original values.

## Implementation

- src/data/v13-profile.json and src/data/v13-pillars.json contain the imported definitions. src/framework.js implements input validation, display conditions and progress.
- src/Assessment.jsx and src/Fields.jsx render the convenor flow. src/RegionalReport.jsx contains office-bearer cards. src/FrameworkAdmin.jsx contains the configuration and administration workspace.
- server/portal.js handles sign-in. server/workspace.js enforces permissions, versions, submissions and scope. server/store.js and server/catalog-store.js persist data in MySQL.
- public/media/SOURCES.md records the centenary greeting artwork sources.

## Assessment cycles

In **Administration → Assessment cycles**, choose **Add cycle**, enter a name and the reference dates, and select the published questionnaire version for each participating category. A cycle can cover Samithi, Bhajana Mandali or both. The cycle list shows each category’s version and included questions by section. Enter new dates from tomorrow onwards in India time. Reporting periods include both boundary dates and must be clear of every in-progress or completed cycle. Continue through **Questions and settings** to **Unit coverage** on the same screen. Select an existing organisational snapshot or confirm a new capture, review the participating units, then confirm coverage and choose **Open cycle**. Optional opening and closing dates limit data entry to those calendar days, inclusive, in India time.

In **Questions and settings**, select a unit category. All active master questions and answer options start included. Select or clear a whole profile section or pillar, or individual questions. Each question shows **Default** while it inherits the master settings. **Custom** lists what changed for that category. Restoring the master settings clears the indicator override. Section counts highlight exclusions. Open **Settings** to adjust response options and indicator settings. **Apply these indicator settings to … too** copies the current settings to the same question in the other category. Response choices remain independent. Add new questions in the master, publish the framework, then select its new version in the draft cycle. Once the cycle opens, its questionnaire is fixed for entry and review.

Each unit has a separate form in each cycle. A new cycle starts with its own source snapshot. Convenor answers, progress and submission status stay with the cycle in which they were recorded. After opening a cycle, its reference dates and questionnaire versions are fixed. Closing it preserves the responses for review. The cycle selector also scopes submissions and audit history.

Cycle bindings in `cycle_framework` apply to the initial cycle as well. Publishing a new master edition archives the previous one. Existing cycles keep their selected versions.

### Organisational snapshot and coverage

Run the numbered migrations through 015 with the existing migration runner. It extends the shared relational hierarchy, stable identity crosswalk, import history and audit tables. The migration login needs permission to create views and triggers. Existing assessments stay associated with their original cycles.

1. In **Administration → Organisational snapshots**, choose **Capture a new snapshot** or browse a previous capture. Each capture stores the hierarchy independently and can be reused across draft cycles. In cycle setup, **Unit coverage** lets you choose a saved snapshot or capture a new one for review. Confirm the capture before the portal requests the hierarchy. Enter a snapshot name and optional description during review. **Finalize and save** stores a standalone snapshot. For a cycle capture, select coverage and choose **Finalize and link to cycle**. **Discard capture** drops the preview and preserves existing cycle coverage. Unfinished captures are marked **Awaiting review** and saved snapshots are marked **Finalized**. The register shows captured hierarchy counts and lists each linked cycle separately with its status. Previous links are labeled **Previous snapshot**. Administrators can delete a saved snapshot that has never been linked, or edit its name and description from the detail view. The backend requests `GET /api/v1/organisation/orgsnapshot?status=1` from the configured Sai Connect origin with the existing server-side bearer credential. System administrators with configuration access manage the endpoint under **Administration → Integration settings**. The service returns the hierarchy at capture time. The separate unit profile request continues to use the cycle’s reporting dates.
2. Review the capture time, counts, hierarchy, comparison and import history. An unsuccessful initial request leaves the draft available for retry. **Regenerate draft snapshot** prepares a fresh hierarchy. Finalizing it retains eligible selections by permanent unit ID and clears confirmation. Failed imports preserve the last valid tree and record the error. Resolve a failed import and regenerate before opening.
3. Select a national, state or district branch, individual units, or a category across India. A partially selected branch shows a mixed checkbox. A branch selection covers all eligible descendants, including those hidden by a search. New live snapshots contain active organisations. Units in categories without a cycle binding remain visible. Choose the draft under **Link this snapshot to an assessment cycle** and select **Link snapshot to selected cycle** to apply the capture and selection. If the draft already has a snapshot, choose **Replace linked snapshot** and confirm the new selection. For the cycle’s current capture, choose **Save coverage** after editing. Confirm the displayed totals before opening.
4. An administrator with publishing permission chooses **Open cycle**. This freezes coverage, checks the reporting period for overlaps and creates one **NOT_STARTED** assessment per selected unit using its category’s pinned framework version. Each assessment is pinned to its captured unit. Its submitted and reopened revisions retain that snapshot ID, visible under **Submissions**. The submission window still controls when a convenor can enter answers.
5. In **Accounts**, assign each convenor their verified functional-unit Locale ID. Monitoring uses the selected cycle’s names, category and parent districts and states. Current account assignments determine access. National administrators can count selected units that are still awaiting a convenor assignment.

| Sai Connect field | Relational mapping |
| --- | --- |
| AdminLevelID and LocaleID | Cycle-specific composite key; the namespaced pair resolves through unit_crosswalk to stable_unit.id. Numeric level values come from the response. |
| AdminLevelName | National, state, district or functional unit in organisation_snapshot.level_kind |
| ParentAdminLevelID and ParentLocaleID | Composite parent reference within the same cycle; both null for national records |
| Name | organisation_snapshot.name |
| CategoryName | Samithi or Bhajan/Bhajana Mandali mapped to category.code and stored as category_id. Sai Connect CategoryID is external to the SDF category master. |
| IsActive and EstablishmentDate | Nullable operational and established_on columns |
| snapshotAt | captured_at in UTC |
| success, totalRecords and summary | Validated against all retrieved records before import |
| SDF coverage | selected defaults to false. Administrative parents never receive assessments. |

When Sai Connect verifies an identifier change, a system administrator with both configuration and publishing rights can use **Reconcile a changed source identifier** in a draft. Supply the previous and new pairs and the evidence. Regenerate to validate the mapping. A collision between established identities requires investigation. The portal does not merge existing assessments. Corrections to a frozen cycle require a separate authorised change with a recorded reason and preserved historical evidence.

The authenticated portal API accepts the actions below with the cycle’s external ID in `cycleId`. Draft mutations also require the revision returned by the snapshot review.

| Operation | Portal action |
| --- | --- |
| Create/edit a draft, read cycle details | saveCycle, state |
| Review hierarchy, validation, comparison and generation history | organisationSnapshot, optionally with compareCycleId |
| Browse and retrieve standalone captures, create a capture, apply it to a draft with selected unit IDs | captureLibrary, viewCapture, captureOrganisation, viewCaptureReview, finalizeCapture, discardCapture, applyCapture, updateCaptureDetails, deleteCapture |
| Generate or refresh from the source | generateSnapshot, regenerateSnapshot |
| Read or update the hierarchy endpoint (system administrator with configuration access) | getOrganisationEndpoint, saveOrganisationEndpoint |
| Reconcile a verified identity | reconcileSourceIdentifier |
| Set absolute coverage by permanent unit IDs, confirm, record a readiness check | saveCoverage, confirmCoverage, validateSnapshot |
| Freeze and create assessments atomically | openCycle |

Sai Connect has confirmed the path and full-response format. Live verification depends on release of the upstream endpoint. The development fixture is in `tests/fixtures/organisation-snapshot.json`. For paged responses the adapter follows same-origin HTTP Link headers with rel=next, checking the capture timestamp and total across pages. Future upstream pagination conventions require confirmation. Missing records are reported as absent, while explicit changes in IsActive are reported separately.

### Shared review environment

Run `npm run db:migrate`, then `node --env-file-if-exists=.env scripts/seed-review-cycle.js` in the review database. The seed enables sample generation and prepares **Assessment cycles → Organisation snapshot review → Organisational snapshot**. Rerunning it preserves the reviewer’s coverage choices and cycle status. New drafts in this environment also receive the seven example organisations. Live imports remain the default for a fresh installation.

For an end-to-end test, include a unit, save and confirm coverage, then open the cycle. The demo convenor accounts for **Samithi A**, **Bhajan Mandali B** and **Samithi C** are respectively **9000000101**, **9000000110** and **9000000103**. In the convenor portal, select the review cycle. Its reference dates describe the reporting period. It has no submission window restriction.

At live cutover, set `organisation_service.source_mode` to `live` for `service_code='hierarchy'` before creating the first live cycle. Each existing snapshot retains its source. Sample identities and account aliases are stored separately from live Sai Connect identities.
