# Samithi Development Framework

Sri Sathya Sai Seva Organisations, India

[Open the portal](https://samithiconvenorquestionnaire.vercel.app/)

The portal helps each Samithi and Bhajan Mandali reflect on its development. Administrators publish a versioned questionnaire and set up assessment cycles. Convenors confirm their unit's details and submit answers for a reporting period. District, state and national office bearers follow progress across the units in their jurisdiction and, where their access allows, answer their own body's questionnaire. After the submission window closes, an authorised administrator can run question-level assessment.

The framework is developmental. It uses no numerical scores and no ranking. **Completion** measures how much of a form, or how many covered units, have been completed. **Fulfilment** describes the evidence for an individual indicator. A grade in one unit category is not equivalent to the same grade in another.

## Who uses the portal

| Person | Workspace | What they do |
| --- | --- | --- |
| Samithi or Bhajan Mandali convenor | Questionnaire | Confirm the state, district and unit, answer the cycle's questionnaire on a phone with automatic saving, submit, and view the submitted responses |
| District, state or national office bearer | Submissions, their own questionnaire, or both, as their access rule marks their designation or role | With view access, open each cycle's tracker for their jurisdiction, including units that have not started, and read submitted revisions. With fill access, answer and submit their district's, state's or national questionnaire |
| System or delegated administrator | Administration | Use the tabs and actions their permissions allow: frameworks, assessment cycles, organisational snapshots, submissions, accounts, user access, integration settings and change history |
| Translator | Translation | Enter and review regional wording in their assigned languages |

## Questionnaire and scope

Questionnaire V1.3 provides the content. Sections 01–10 of Developer Specification V1.1 inform the implementation, subject to National IT's explicit scope. This release covers convenor capture, configuration, monitoring, Level 1 question assessment, and pillar and overall gradation (Levels 2 and 3). Periodic support is outside this release.

| Section | What the convenor records | V1.3 import |
| --- | --- | --- |
| Unit profile | Identity, membership, Sevadal, Bal Vikas, office bearers, villages, schools, service centres, growth and continuity, premises, regular and occasional wing activities | 32 cards |
| Nine pillars | P1 Functional Vibrancy (9) · P2 Member Participation and Engagement (17) · P3 Spiritual Orientation and Samithi Culture (7) · P4 Leadership and Collective Functioning (11) · P5 Youth Engagement and Sustainability (9) · P6 Societal Connect and Impact (5) · P7 Planning and Organisational Discipline (17) · P8 Planning Autonomy and Local Initiative (9) · P9 Financial Discipline (8) | 92 questions |
| Reflections | Strength, challenge, support needed and an optional practice worth sharing | 4 questions |

The counts describe the imported definitions in `src/data/v13-profile.json` and `src/data/v13-pillars.json`, which include OD-06 (advance notice) and OD-13 (reporting timeliness). Each convenor receives the edition published in MariaDB and bound to their cycle. The questions they see depend on that edition, the cycle's question selection and their earlier answers. Questionnaire wording, frequency and coverage questions recorded in the handover still need content-owner approval.

Some document items share a card. For example, YS-07a contains six youth counts, and MP-09 preserves the two Centenary years. Office positions and other fixed rows retain their identities. Blank counts, unknown counts and zero have distinct meanings.

**Importing V1.3 into a database.** `npm run db:import-questionnaire -- --to <database> --reference <database>` puts these definitions into a working draft of the master framework of Samithis and Bhajan Mandalis: the unit profile, the nine pillars and the reflections, with every question's answer type, choices, limits and conditions, and the Sai Connect profile data points that fill the profile, mapped as `scripts/map-sai-connect.js` maps them. Every pillar, question, field and choice is translated into the eleven regional languages: with the reference database's wording for the same phrase where it has one (its master's working draft, or else its published version), and otherwise with the V1.3 translation set in `tests/fixtures/question-languages.json.gz`. Translations stay drafts for review in **Translation**; data point labels stay in English. The draft is the target's working draft if it has no pillars or questions yet (its data points are kept, and questions link to the one with the same Sai Connect path), or else a new working draft named "Questionnaire V1.3". Nothing is published, and a working draft that already has questions is refused. `--check` reports what would be imported, compares the questions with the reference's master by code, and changes nothing.

| Answer type | Behaviour |
| --- | --- |
| Single select | Choices side by side or in a stack. More than eight choices default to a dropdown. |
| Dropdown | A compact list of choices |
| Multi select | Optional minimum and maximum. A maximum of 2 allows up to two choices. A minimum and maximum of 3 requires exactly three. Blank limits allow any number of applicable choices. Exclusive choices cannot be combined with others. |
| Whole number, decimal | Minimum (0 by default) and maximum. Another answer can cap the value, for example a subset cannot exceed its total. The cap can be an earlier question, a field or the total line of an earlier grouped-fields question, or, for a field in a group, another field of the same group. Lists of records cannot set a cap. |
| Text, date | Text up to 6,000 characters. Dates can have a range and a limit taken from another answer. |
| Grouped fields | Several subfields on one card, each with its own display condition. When every field is a whole number or decimal, **Show a total of the fields** adds a total line under them, with its own label. It is off unless chosen, and clearing the tick removes the total. |
| Repeatable records | Rows the convenor adds, or fixed rows such as office positions that keep their identity. The form shows one open record per screen, titled **Record 2 / 9** with the record's first answer; **Next** and **Previous** move between its records before moving to another question, and **Add record** opens the new record. Previews show records the same way. |

Questions can also offer "I don't know" and "Not applicable", ask for extra detail on a choice, show calculated totals and depend on earlier answers. Format and upper limits are checked during entry and on the server when an answer is saved. **Next** checks the current field, record or question. **Previous** allows returning to earlier fields with required responses outstanding. Submission checks every applicable question again. Clearing an answer removes the manual response and its edit provenance while preserving read-only source data and configured roster positions. A returning convenor resumes at the next unanswered card. After submitting, the receipt offers **View submitted responses**.

## Questionnaire languages

The questionnaire is available in English, Hindi, Tamil, Telugu, Kannada, Malayalam, Odia, Marathi, Gujarati, Bengali, Punjabi and Nepali.

- Choose the form language at sign-in or switch languages while completing a card. Saved answers use stable identifiers, so switching keeps them. The administrator preview uses the same wording.
- Administrators write sections, questions, answer choices and help in English. In **Translation**, filter by language and choose **Missing translation** or **English changed**. The searchable item list shows each item's English original and regional wording. **Needs attention** groups missing translations and changed English, including section labels, answer choices and data points.
- If another session saves the same edition while a translator has unsaved wording, the translator's save still goes through when the other session changed other phrases, and the other session's changes are kept. If it changed the English, wording or status of a phrase the translator is saving, nothing is saved: the editor loads the latest wording and keeps what the translator typed. Any phrase the other session also changed is marked with its saved wording and status, and its review or approval mark is cleared. The translator checks the marked phrases and saves again.
- Imported shared wording is stored in `translation_entry` by key, locale and release. The portal fetches one language at a time. Wording edited in the portal is stored with the versioned framework definition and takes precedence. Existing V1.3 forms can use the shared translations without changing their question IDs or submitted responses.
- The initial regional drafts were generated offline with the English-to-Indic IndicTrans2 model. National IT can coordinate native-speaker review, particularly for Sai Organisation terminology and response scales. [IndicTrans2](https://github.com/AI4Bharat/IndicTrans2) · [Model checkpoint](https://huggingface.co/adalat-ai/ct2-rotary-indictrans2-en-indic-dist-200M)

| Phrase status | Meaning | Set by |
| --- | --- | --- |
| Missing | No regional wording yet | — |
| Draft | Wording entered or edited and not yet reviewed | Translator, or a system administrator with configuration access |
| Reviewed | Checked and sent for approval | Translator |
| Approved | Accepted for publication | An account with publishing permission, under **Frameworks → Translation** |
| English changed | The English original was edited, so the phrase returns for review in every regional language | Automatic |

Publishing a framework is blocked while active questionnaire wording lacks a translation, or while a phrase with a review status is not yet approved, in any language available to respondents (**Settings → Languages available to respondents**). A language switched off there is not checked, and translators can still work on it.

**Approving many phrases at once.** An approver can tick **Approve translation** phrase by phrase, or approve one language in one step. Choose the language, then **Reviewed** or **All phrases** under **Show phrases**, and narrow the list with the search if needed. **Approve all reviewed** approves every reviewed phrase that has wording and is shown, in that language only, after a confirmation that gives the count. Phrases in Draft, Missing or English changed are left as they are. Save or discard unsaved changes first. If another session changes the English, wording or status of one of those phrases in the meantime, nothing is approved and the latest wording is shown, so the approver can check it and approve again. Changes to other phrases or items do not stop the approval. The change history records one entry with the language and the number approved.

## Sign-in and access

Sessions last eight hours in an HttpOnly, SameSite=Strict cookie, which is marked Secure on Vercel.

| Who | Identifier | Credential | Available when |
| --- | --- | --- | --- |
| System administrator (a number in `SYSTEM_ADMIN_PHONES`) | Registered mobile | The server's `ADMIN_PASSWORD` | `ADMIN_PASSWORD` is set and the number has an active account |
| Local admin and translator accounts whose number is not in `SYSTEM_ADMIN_PHONES` | Registered mobile | A six-digit one-time password sent by SMS to that number, valid for 5 minutes and five attempts. The isolated review uses an operator code instead, as for the configuration editor. | The `OTP_*` settings |
| Delegated admin profile | Registered mobile or six-digit Sai Connect ID | A six-digit one-time password sent by SMS to the mobile recorded on the profile, whichever identifier was typed, valid for 5 minutes and five attempts | The profile is active, has a recorded mobile and at least one admin role, with the `OTP_*` settings |
| Local configuration editor or approver | Registered mobile | An account-specific code from `npm run access:code -- <mobile>`, valid for the current and previous five-minute window | Always |
| Sai Connect member | Six-digit Sai Connect ID or ten-digit registered mobile (+91 accepted) | A six-digit one-time password sent by SMS to the mobile registered in Sai Connect, valid for 5 minutes and five attempts | `SDF_TESTING_MODE` unset or `false` (the default), with the `OTP_*` settings |
| Sai Connect member, testing | As above | A six-digit single-use code issued by an administrator, valid for 10 minutes and five attempts | `SDF_TESTING_MODE=true` with the live assignment catalogue |
| Local demo accounts | Demo number | Demo code **123456** | An isolated demo only: `SDF_TESTING_MODE=true` with `SAICONNECT_ROLES_LIVE=false`, outside Vercel production |

### Sai Connect levels and access rules

| AdminLevelID | Level | A matching access rule grants |
| --- | --- | --- |
| 1 | Samithi / Bhajan Mandali | Fill and submit the unit's questionnaire, then view its submitted responses |
| 2 | District | Fill and submit the district's own questionnaire, view submissions and the tracker for the district, or both |
| 3 | State | Fill and submit the state's own questionnaire, view submissions and the tracker for the state, or both |
| 4 | National | Fill and submit the national questionnaire, view submissions and the tracker across India, or both |

Under **Administration → User access → Add access rule**, choose the administrative level and select one or more assignments. In **Add access rule** and **Edit**, the portal fetches designations and custom roles from Sai Connect with `GET /api/v1/access/roles?adminLevelID=…`. Saving validates each selected ID and assignment type against that level's current catalogue. Production uses the live catalogue. An isolated demo environment can select its sample catalogue with `SAICONNECT_ROLES_LIVE=false`. Review rules apply only to sample identities. Administrators can edit or deactivate rules and inspect the rule history. In a district, state or national rule, each selected designation or role has its own **Fill** and **View** ticks, so one rule can let some designations answer the level's questionnaire and others view its submissions. **Fill** lets members answer for their own district, state or national body in cycles of that level, as convenors do for their unit. They never fill a unit's questionnaire. **View** gives the submission tracker and submitted responses for their jurisdiction. Tick either or both; a designation or role with neither is not part of the rule. The rule list shows who fills and who views. Rules saved before these ticks apply their rule-wide permission to every designation and role, and show it ticked for each when opened with **Edit**.

The portal matches the typed assignment ID and level of the validated member, then follows the current hierarchy to eligible units. A member with several eligible assignments chooses a role and jurisdiction after sign-in, and the server re-checks the selected assignment on every request. A convenor who also holds a district viewing role can fill in their own unit's questionnaire and track submissions in their district. An office bearer whose rule fills sees a **Fill questionnaire** choice for their district, state or national body, beside the viewing choice when the rule also views. It opens that body's questionnaire in the open cycle of its level, with the same steps as a unit: confirm the details shown (the body's name and, for a district, its state), answer and submit. It has no Samithi profile in Sai Connect, so no answers are filled in from Sai Connect. Viewers see these questionnaires in the tracker within their jurisdiction: a state viewer sees the state's districts and the state itself. The tracker includes unfinished assessments. History shows frozen submissions by cycle with their original locations. When a unit moves, its history follows its current jurisdiction.

### Admin roles and profiles

Create an admin role with the required permissions, then assign one or more roles to a profile identified by a digits-only Sai Connect ID and a ten-digit registered mobile. The role editor shows the actions and scope of each permission. The profile editor combines the permissions of all selected roles and lists each permission once. Access changes apply to the next request. Admin profile authentication and permissions are managed within SDF. Member validation and OTP apply to questionnaire and submission-viewer access.

For **Edit translations**, select translation languages once for the person in **Admin profiles**, even if several roles grant the permission. Each person can have different languages for the same role. Translation access combines their active grants and is checked on each request.

| Permission | Code | Delegated admin roles | Allows |
| --- | --- | --- | --- |
| Edit frameworks | `frameworks` | Yes | Create, rename and discard framework drafts. Edit sections and pillars, questions, answer settings, indicator classification and whether an indicator is assessed. |
| Edit assessment criteria and run assessments | `assessment` | Yes | Edit the evidence, rules, findings and notes used to assess each indicator and the pillar and overall gradation rules, in framework drafts and for a cycle, and run question assessment and gradation |
| Edit assessment cycles | `cycles` | Yes | Set up cycles and their questions and settings, capture the hierarchy, select participating units, add units to an in-progress cycle and extend close dates |
| Edit Sai Connect data points | `dataPoints` | Yes | Add, edit and remove the master data points |
| Publish frameworks and open cycles | `publish` | Yes | Publish a framework version, approve reviewed translations, open, deactivate and reactivate cycles, and run question assessment and gradation |
| Edit translations | `translate` | Yes | Enter regional wording and mark it reviewed, in the languages assigned to the person |
| Review and reopen submissions | `reopen` | Yes | Reopen submitted assessments with a recorded reason, within the person's viewer jurisdiction |
| View dashboards | `dashboard` | No | Completion figures, submission status and progress |
| View responses | `responses` | No | The submission tracker and submitted answers |
| Export records | `export` | No | Assessment records for the selected cycle |
| Download submission workbooks | `exportSubmissions` | Yes | One submitted revision or a workbook of all submitted units, within the person's Sai Connect viewing jurisdiction |
| View change history | `audit` | Yes | Recorded changes to frameworks, accounts, cycles and accessible submissions |
| Manage accounts and access | `users` | Yes | Local accounts, access rules, admin roles and profiles, and member sign-in codes |
| Manage Sai Connect integration settings | `integrations` | Yes | The Sai Connect endpoint used to capture the organisational hierarchy |
| Manage portal settings | `settings` | Yes | The **Settings** tab. Anyone with **Manage accounts and access** has it too |

The four editing permissions replace the former **Edit framework and assessment cycles** (`configure`). Grants that still name `configure`, in local accounts or admin roles, are read as all four, so nobody loses access; saving the account or role stores the new codes. One editor can change several parts at once, so the server compares each save with the stored version and asks for the permission of every part that changed. For example, an account with only **Edit assessment criteria** can open a question and change its rule and notes, but not its wording, and a cycle's criteria but not its dates or questions. Without a permission, that part of the editor stays visible but read-only.

**Settings.** The **Settings** tab holds portal-wide settings. Under **Viewing submitted answers**, one switch each for District, State and National decides whether Sai Connect members whose assignment at that level lets them view submissions can open submitted answers. With a level switched off, its viewers still see the tracker and who has submitted, and **View submission** is replaced by "Answers not shown at your level". The server refuses to open those answers. A member with assignments at several levels uses the broadest one for each unit. All three switches start on. Local accounts are unaffected; their access still comes from **View responses**.

- **Printing and downloading answers** has the same three switches. It decides whether those viewers can print or download, as PDF, the answers they can open. A level that cannot open answers cannot print or download them either, whatever this switch says. All three start on.
- **Pillar and overall grades** has the same three switches. It decides whether those viewers also see the unit's pillar and overall grades, with their findings, in the answers they open. They see final grades only; drafts stay with portal accounts. A level that cannot open answers does not see grades either. All three start off, so grades stay with portal accounts until a level is switched on.
- **Questions added to an in-progress cycle** decides what happens when questions switched on in an in-progress cycle apply to a unit that has already submitted. On, which is the default, the questionnaire reopens automatically. Off, it stays submitted: saving the cycle lists those units, the cycle's audit history names them, and they are reopened by hand from **View Submissions**.
- **Previous cycle answers** lets convenors see the answers their unit submitted in its most recent earlier cycle, by reporting period, leaving out deactivated cycles. They are read-only: a collapsed **Answer given in …** note under each question, and **View answers from …** under **Form options**. Nothing is copied into the new cycle. It starts off.
- **Languages available to respondents** has a switch for each regional language; English is always available. A language switched off is left out of the language choice on the first page and under **Form options**, for convenors, office bearers and everyone else signed in to the portal; anyone who had chosen it sees English until it returns. Translators still work on it under **Translations**, the convenor preview still offers it, and publishing a framework does not check its translations. Switching a language on first lists, for each framework's published version and working draft, how many phrases have no translation in it and how many translations wait for approval, and asks before saving. Every language starts on. A cycle can replace this list for its own respondents; see **Languages** under [Assessment cycles](#assessment-cycles).

Each setting saves separately. Each change is recorded and listed under **Recent changes**. Apply migration 024 (`npm run db:migrate`) before changing settings; until then, every setting keeps its default.

**Maintenance mode.** System administrators (`SYSTEM_ADMIN_PHONES`) also find **Maintenance mode** at the top of the **Settings** tab, for deployments and other work that needs the portal to itself. Switching it on, after a confirmation, leaves the portal to that administrator alone. Everyone else, including other administrators, translators, convenors and office bearers, is told "The portal is closed for maintenance" with the optional note, such as "Back by 6 pm", when they sign in and on their next request; answers not yet saved stay on their page with **Retry save**. Another system administrator can still sign in with the password and is offered to **Take over maintenance mode** or **Switch off maintenance mode**. While it is on, the holder sees a reminder at the top of every page. Switching it on and off, taking it over and changing the note are recorded under **Recent changes**. It is stored as the `maintenance` row of `portal_setting`, so it needs migration 024 and no other database change; `npm run db:copy-configuration` neither copies nor replaces it.

When adding or changing a permission, update its group, label, actions and scope in `src/data/permissions.js` alongside its server checks. Set `adminRole: true` for permissions that delegated administrators can receive. The role editor, profile preview and server allowlist read that catalogue.

Local accounts under **Administration → Accounts** use the role restrictions in `src/data/roles.js`:

| Local role | Permissions |
| --- | --- |
| `convenor` | None. Questionnaire access for the assigned unit and any additional authorised units. |
| `dp`, `state` | `dashboard`, `responses`, optionally `export` |
| `national` | `dashboard`, `responses`, `export` |
| `config` | `frameworks`, `assessment`, `cycles`, `dataPoints`, `audit` |
| `translator` | `translate`, in one or more assigned regional languages |
| `approver` | `publish`, `reopen`, `audit` |
| `admin` | `frameworks`, `assessment`, `cycles`, `dataPoints`, `publish`, `reopen`, `users`, `settings`, `audit`, `responses`, `dashboard`, `export` |

To give a local translator access, open **Administration → Accounts → Add account**, enter their registered mobile number and name, choose **Translator** and select one or more regional languages. They sign in with that number and a one-time password sent to it by SMS; only the numbers in `SYSTEM_ADMIN_PHONES` use `ADMIN_PASSWORD`. Publishing, English authoring and account management stay with their respective roles. Run `npm run db:translation-scope` before deployment to preserve existing language assignments in MariaDB.

### SMS one-time passwords and member sign-in codes

For a real member, the portal calls `GET /api/v1/validate-user?userId=…` with the service credential. The returned identifier must match the lookup. Only a designation or custom role with an active matching SDF rule and administrative level can continue to verification. This applies to every Sai Connect member, convenors and office bearers alike.

`SDF_TESTING_MODE` chooses how members prove who they are. Unset or `false`, the portal sends a one-time password by SMS. `true` keeps administrator-issued sign-in codes for testing. Any other value stops member sign-in with a configuration error.

**SMS one-time password.** The portal generates a six-digit code and sends it through the 24x7sms HTTP API 2.0 (`SendSMS.aspx`, `ServiceName=TEMPLATE_BASED`) with the approved DLT template. It goes only to the mobile registered in Sai Connect, never to a number typed at sign-in, and the message must match the template exactly. The code lasts 5 minutes, works once and allows five attempts. A member can request one SMS a minute. Only a keyed hash of the code is stored, and the member is checked with Sai Connect again when the code is entered. If the gateway refuses the message, the member sees that the code could not be sent and can try again at once; the server log records the gateway reply with the number and code masked. Administrators outside `SYSTEM_ADMIN_PHONES` receive the same code, with the same limits, on the mobile recorded on their admin profile or portal account, whatever `SDF_TESTING_MODE` says; a member's code cannot sign in an administrator, or the reverse.

**Admin sign-in codes when SMS is down.** A system administrator (`SYSTEM_ADMIN_PHONES`) can choose **Issue sign-in code** on an active admin profile under **User access → Admin profiles**. The portal shows a six-digit code to share privately with that admin. It is valid for one sign-in within 10 minutes, whatever `SDF_TESTING_MODE` says. While it is valid, signing in with that admin's Sai Connect ID or mobile number asks for it (**Admin sign-in code**) instead of sending an SMS; once it is used or expires, sign-in sends an SMS again. Issuing a code replaces any code the admin is waiting for, and is recorded as an `ADMIN_SIGN_IN` event. The code signs in with all of the admin's permissions, so only system administrators, who sign in with the password and never need an SMS, can issue one. Local portal accounts outside `SYSTEM_ADMIN_PHONES` still receive their codes by SMS.

Run `npm run sms:check` to confirm the SMS settings and show the remaining credit; it sends nothing. `npm run sms:check -- <10-digit mobile>` sends one test code to that number and prints the gateway reply. A reply of `Template Does Not Match` means the message differs from the DLT template; set `OTP_MESSAGE_TEMPLATE` to the approved wording, with `{#num#}` where the code goes.

**Administrator-issued codes (testing).** With `SDF_TESTING_MODE=true` and the live assignment catalogue, an administrator with **Manage accounts and access** can use **User access → Sai Connect access rules → Issue member sign-in code**. Enter the member's ID or registered mobile and share the six-digit code privately with that member. They enter their identifier and the code at sign-in. Each code lasts 10 minutes and works once. Five unsuccessful attempts exhaust it, and reissuing replaces the previous code. Issuance is audited. Admins use their existing sign-in.


### Local demo accounts

The portal has no demo sign-in for Sai Connect members; members sign in with their own Sai Connect ID or registered mobile. An isolated demo (`SDF_TESTING_MODE=true` and `SAICONNECT_ROLES_LIVE=false`, outside Vercel production) keeps local demo accounts that sign in with their number and the demo code. They retain changes between visits, so use fictional answers.

| Contact | Initial scenario |
| --- | --- |
| 9000000100 | Unregistered |
| 9000000101 | New Samithi convenor |
| 9000000102 | Partially filled Samithi form |
| 9000000103 | Filled Samithi form |
| 9000000104 | District President |
| 9000000105 | State office |
| 9000000106 | National office |
| 9000000110 | Bhajan Mandali convenor |

The shared review portal includes **Access review · 2024** and **Access review · 2025**, two synthetic reporting rounds with five published questions each. To populate them on a database already provisioned for sample organisational captures, run `node --env-file=.env scripts/seed-access-review.js`. It uses the published framework, creates dedicated historical cycles and preserves existing reviewer edits on rerun.

For system administration, set `ADMIN_PASSWORD` and `SYSTEM_ADMIN_PHONES` in the ignored local `.env` file and in the Vercel environments that need administrator sign-in. `SYSTEM_ADMIN_PHONES` lists the system administrators' 10-digit mobile numbers, separated by commas. It is a setting so that the numbers stay out of this public repository. Each number needs an active account: `npm run db:setup`, which also runs on every production deployment, creates an active administrator account for each number that has none, and makes an existing account for it an active administrator. A system administrator signs in with the password whatever the account's role, and cannot use a member code. Nobody else can use the password: other admin and translator accounts and delegated admin profiles receive a one-time password by SMS. A password session ends when its number is removed from `SYSTEM_ADMIN_PHONES`. Start the local portal with `npm run dev:local`, choose your language, enter a system administrator's number, select **Continue**, then enter the password and select **Sign in**. The shared review database keeps its demo system administrator, **9000000109**, which its seed scripts use; it signs in with the password only where it is listed in `SYSTEM_ADMIN_PHONES`. Restart the local server after changing the password. The configuration editor (**9000000107**) and approver (**9000000108**) use an operator code, for example `npm run access:code -- 9000000107`. The command reads `SESSION_SECRET` from the environment or the local `.env` file.

## Framework administration

1. Open **Frameworks** to edit the shared master. **Framework version or draft** switches between named working drafts, the active publication and earlier editions. Published editions open read-only. **Version summary** shows the counts for each edition.
2. Add, edit, reorder or deactivate questions, options, subfields, pillars, data points and indicator metadata. In **Questions / Indicators**, **Use existing** opens a copy of an item from the working master. Choose a destination with the section filter before copying, or keep the source section. Choose **Review item**, check the suggested indicator number and copied English wording, answers and settings, then choose **Save draft**. The copy has its own identity and translation review history. Every question and indicator row has **Preview**, in drafts and in read-only editions. For a question, it opens the convenor preview at that question. For an indicator, it opens the evidence preview. Sample answers stay in the panel only and are never saved. For a new section or pillar, enter its **Section abbreviation** (for example, OD). Choose a section or pillar before adding an indicator. In its editor, the prefix is fixed and the **Indicator number** can be edited, for example **04** beside **OD-**. MariaDB reserves each assigned number across frameworks. Renumbering a draft keeps its responses and evidence linked to the same entity. Published editions retain their original numbering. To move a question to another section or pillar, choose it under **Section / pillar** in the question's details. The question takes that section's abbreviation with the next free number suggested, which can be changed, and goes to the end of that section; use the arrows to place it. It keeps its identity, wording, translations, settings and links, and published editions keep it where it was, under its old code. Display conditions must still refer to earlier questions, so a move that would break one is refused with the reason. Evidence-only indicators stay in their pillar; copy one with **Use existing** instead. **Remove choice** and **Remove field** delete an answer choice, or a field of a group or record, from a draft while no published version of this framework has it and nothing in the draft uses it. Under each choice and field, and on a question's **Details**, the editor lists where it is used: display conditions, limits and totals, record settings, indicator evidence, assessment rules and data point calculations. Each is a link that opens that question, indicator or data point, after asking if this one has unsaved changes. While anything uses it, **Remove** is unavailable, and the server refuses the removal naming every use. A choice in a published version can only be deactivated: untick **Active** under **Choice settings**, so convenors no longer see it while past answers keep it. A field in a published version stays. The fields and choices of an unsaved question, including a copy made with **Use existing**, can change code or be removed; once saved, their codes are fixed, so a different code needs a new field or choice. Deleting a question is refused while another question, indicator or data point uses it, naming every use.
3. Choose **Use for a draft** on a published edition or working draft. **Create a new working draft** asks for a name and opens a separate copy. **Replace an existing working draft** overwrites the chosen draft and keeps its name. **New blank draft** asks for a name and starts an empty working draft, with no sections, pillars, questions, indicators or Sai Connect data points. Add a section or pillar before its first question. A blank draft cannot be published until it has at least one visible question. **Rename draft** changes the selected working copy's name. **Discard draft** permanently removes the selected working copy after confirmation and returns to the active published version. Saves and translation reviews apply to the selected draft. Publishing makes that draft the next active version and keeps the other drafts. Existing forms and assessment cycles keep their assigned versions.
4. If another session saved a change first, such as a translation or another item, your change to a section, question, indicator or data point is still saved, along with the translations saved in the meantime. If the other session changed the same item, or the list you are reordering, your change is not saved. The editor reloads the latest version and asks you to make the change again. Other problems, such as an indicator number that is already in use, keep the editor open for correction. The result of each save stays in view at the top of the page.

**Changing a published version's assessment settings.** A published or archived edition opens read-only, but a question's assessment settings can still change there without a new version. On a question with indicator settings, **View details** offers **Edit assessment settings** to an account with publishing permission and the permission a draft edit of the same settings needs: framework editing for **Assess this indicator**, the classification and the critical, pillar, overall, findings and results flags; assessment criteria for the fulfilment rule, its evidence and the assessment notes. The question, its answers and its wording are shown but not changed. **Save settings** first names the cycles that use these settings, which are those using the version without settings of their own for what changed, and asks to confirm. They then work with the new settings; question assessment and grades already produced in them are marked superseded, with **Master assessment settings changed** in each cycle's history, and must be run again. A change that would leave a cycle's own settings unusable, such as its own rule needing evidence the version no longer links, is refused with the cycle's name. Cycles with their own settings for what changed are not affected. Archived cycles keep their settings and results: what changed is saved as their own settings, and their results keep the rule they were assessed with, recorded as **Master assessment settings kept**. A fulfilment rule cannot be removed from a published version; turn off **Assess this indicator** instead. A question without indicator settings in the version gets them in a cycle's **Questions and settings**. Working drafts are not changed, so make the same change in a draft if the next version should have it. The change is recorded in the framework's history as **Changed assessment settings in a published version**.

**Convenor preview.** **Preview** on a draft or published edition shows the form as a convenor sees it on a phone, on the convenor's own screens: the unit details to confirm, the sections, each question card with its checks, conditions and lists, the review and the submission. The phone has a common phone screen of 390 × 844 points and is scaled as a whole to fit the window, so it keeps its shape and layout on every computer. A question's **Preview** opens the phone at that question; to reach a question that its conditions hide, answer the earlier questions in the phone. In a question's editor, **Phone preview** shows the phone beside the editor, with the data choices below it. Changes appear in the phone as they are typed, before they are saved, and the answers entered in the phone are kept. The form starts with sample data, which **Change the sample Sai Connect data** adjusts. An account with Frameworks or Data points permission can start it with a Samithi's Sai Connect data instead: find the Samithi or Bhajan Mandali either from its convenor, by entering the convenor's 6-digit Sai Connect ID or 10-digit mobile number and choosing **Find the Samithi**, which looks up the member's roles through the configured Sai Connect validation endpoint and picks the unit the member serves (a member with roles in more than one lists them to choose from), or by **Name in the organisation snapshot**, which searches by name, district or Sai Connect ID in the latest live organisation snapshot; check the reporting period, which starts as the last 12 months; then choose **Confirm period and load data**. No cycle or publication is needed. The phone receives only the Sai Connect values its answers display, as a convenor's browser does. Answers, confirmations and the submission stay in the phone and are never saved, and no assessment record is created or changed. The whole framework is shown, because a cycle's choice of questions and answer choices for a category does not apply. The form language is chosen in the phone under **Form options**, as a convenor chooses it. After a question's Sai Connect links change, the preview asks for the data to be loaded again.

**Frameworks for each admin level.** **Framework level** in **Frameworks** and **Translations** chooses which framework to work on: **Samithi and Bhajan Mandali** (the master above, used by every existing cycle), **District**, **State** or **National**. Each level's framework is maintained separately, with its own working drafts, published versions, version summary and translations. It keeps the same structure, answer types, indicator settings and editor; only its questions and indicators differ. A level shows **Not started** until someone with framework permission chooses **New blank draft**, or **Copy another level's framework** to start from a published version of another level and then change its questions and indicators. Starting a level creates its framework and category, coded by the level (`district`, `state` or `national`). The master framework and its categories (`samithi` and `bhajan-mandali`) are not created this way; they come with the database. While the master has no version, for example in a new database, **Frameworks** offers the same **New blank draft** and **Copy another level's framework** to start it. **Clone framework** cannot use those codes. Publishing a level's draft creates that level's version 1, 2 and so on, independently of the other levels.

**Cycles for each admin level.** Once a level has a published version, **Admin level** in the cycle details chooses who the cycle assesses: **Samithis and Bhajan Mandalis** (the default, unchanged), **Districts**, **States** or **National**. The cycle then binds a published version of that level's framework, and its questions and settings come from that version. A cycle assesses one level only. Its organisational snapshot is the same Sai Connect hierarchy, but **Unit coverage** offers the districts, states or national body of the snapshot instead of units, and **Open cycle** creates one questionnaire for each. The level can change while the cycle is a draft, until a snapshot is linked; then it is fixed. Reporting periods may overlap, within a level or across levels. An overlap with an in-progress, completed or archived cycle of the same level is shown as a warning in the cycle details, which ask before saving it, and at **Open cycle**. Cycle cards show the level and the number of bodies covered. The submission tracker groups districts under their state and national body, and states under the national body; its progress table lists Districts, States or National instead of Samithis and Bhajan Mandalis. Dashboards and exports include them in the same way. Apply migration 025 (`npm run db:migrate`) before opening a District, State or National cycle; it extends the participant view that scopes the tracker, dashboards and exports for accounts other than the system administrator. Samithi and Bhajan Mandali cycles work as before with or without it. District, state and national office bearers answer these questionnaires when their access rule fills; see **Sai Connect levels and access rules**.

### Indicator and question controls

Under **Questions / Indicators**, choose **Add indicator** or edit an existing item.

| Tab | Purpose |
| --- | --- |
| Details | English question, explanatory notes, answer instructions, **Active in this framework**, **Assess this indicator**, classification and reporting settings |
| Answers | **Required**, answer type, choices and **Choice settings → Active**, limits, subfields, rows, display conditions, Sai Connect answer source and **Preview on a phone** |
| Assessment | Available after **Assess this indicator** is on. Fulfilment rules, linked evidence and **Test this question**. |
| Evidence | For indicators based only on existing evidence, which use the tabs Details, Assessment and Evidence |

Turning on **Use in the pillar grade** also selects **Use directly in the overall grade**, which an editor can then clear independently. Developmental findings have a separate inclusion flag. New indicator settings enable assessment, grading, support needs and results by default. Critical indicator starts off. Use the arrow buttons next to a question or choice to set its display order. Publish the draft when ready. Existing cycles and historical responses keep their pinned wording, translations, choices and order. Publish a master question once. In **Assessment cycles**, each participating category can use its own master version, indicator settings and enabled answer choices.

## Assessment cycles

In **Administration → Assessment cycles**, choose **Add cycle** and work through four steps on the same screen: cycle details, **Questions and settings**, **Unit coverage**, then **Gradation**. A cycle can cover Samithi, Bhajana Mandali or both.

Each cycle in the list is a card that leads with its stage: **Setting up**, **Opens …**, **Open for submissions**, **Question assessment**, **Pillar gradation**, **Overall gradation**, **Graded · draft**, **Graded · overall draft** or **Graded · final**, with **· needs rules** or **· N set aside** when something needs attention. Five steps show how far it has got (set up, submissions, question assessment, pillar gradation and overall gradation), each with its count, such as 1,240 of 3,056, and **Draft** or **Final** once a gradation level is complete. Below them, **Next step** says what to do and offers the one action that does it, such as **Run question assessment**. A bar shows how many units have submitted. **View submissions** and **Edit** sit beside the stage, and **More** holds **Unit coverage**, **Extend close date**, **Add questions from draft**, **Apply translation fixes from draft**, **Reopen pillar grades** and **Reopen overall grades** when they are final, and **Deactivate**. **Details** opens the reporting period and submission window, the snapshot and coverage, submissions by category, the counts for each assessment level with whether its grades are draft or final, and each category's version and included questions by section.

| Status | Shown as | Meaning |
| --- | --- | --- |
| `draft` | Draft | Dates, versions, questions and coverage can change |
| `open` | In progress | Opened by an account with publishing permission. The reporting period and versions are fixed. Questions and settings can still change within those versions. Units of the linked snapshot can be added or removed. Convenors enter answers within the submission window. |
| `closed` | Completed | No further entry. Responses remain available for review and question assessment can run. Questions can be switched off and their settings changed, but no question can be added, because no one can answer it. |
| `archived` | Archived | Historical cycle |

| Date | Purpose | Rule |
| --- | --- | --- |
| Reporting period (from, to) | The period the answers describe | Required and inclusive. A prior period: it must end before submissions open, that is before **Opens on** or, without it, before the day the cycle is opened. A cycle opening on 1 January 2027 can assess any period up to 31 December 2026. May overlap an in-progress, completed or archived cycle of the same level: the cycle details warn and ask before saving, and **Open cycle** warns again. Fixed once the cycle opens. |
| Opens on, closes on | The submission window | Optional inclusive calendar days in India time. Without **Opens on**, submissions start when the cycle is opened. Without **Closes on**, they continue until the cycle is marked **Completed**, and question assessment can run only after that. |

**Opens on** and **Closes on** may be today or later in India time: a cycle opening today accepts submissions as soon as it is opened, and one closing today accepts them until midnight. The server uses the same date checks as the editor. To prepare a cycle before its period ends, set **Opens on** to a day after the period. Opening a cycle checks the period again, so a draft saved under the earlier rule, which required a period starting tomorrow or later, must be changed before it opens.

The dates of an in-progress cycle can also be changed in the cycle editor. Changes to when convenors can submit, other than a later close date, are listed under the dates and must be confirmed when saving: an earlier close date, a close date added or removed, and a different opening date. A later opening date pauses submissions until that day; answers already saved are kept.

To give convenors more time, choose **Extend close date** on an in-progress cycle that has a close date. The new date must be later than the current one, and today or later in India time. Only the close date changes. Submissions already made stay as they are, and the extension is recorded in the cycle's audit history as **Extended close date**. Completed cycles cannot be extended.

**Languages** in a cycle's **More** menu sets the languages its convenors and office bearers can choose in their form, at any time until the cycle is archived; it needs permission to configure cycles. **As in Settings**, the default, follows **Settings → Languages available to respondents**. **Choose for this cycle** gives the cycle its own list, which replaces the portal-wide one for that cycle: it can leave out a language that Settings offers, or offer one that Settings does not. English is always available. A respondent using a language the cycle no longer offers sees the form in English, and their saved choice returns in a cycle that offers it. The language choice on the first page, before sign-in, still follows Settings. Admin pages, translation work, the convenor preview and the publishing checks are not affected. Offering a language that the cycle had not offered first lists, for each category, how many of the phrases the cycle uses have no translation and how many translations wait for approval in its version, and asks before saving; convenors see English wherever a translation is missing. The cycle's **Details** show its languages, and each change is recorded in its history as **Changed cycle languages**. The list is kept in the cycle's policy, so no database change is needed.

An account with publishing permission can choose **Deactivate** on an in-progress, completed or archived cycle, and confirm. A deactivated cycle keeps its status, dates, questions and coverage. It accepts no new or changed submissions, and question assessment and gradation cannot be queued or run for it. Its submissions stay viewable, read-only. The cycle list, the submission tracker and the convenor's cycle selector show it as **Deactivated**, and progress figures leave it out. Choose **Reactivate** to restore the cycle as it was. Both changes are recorded in the cycle's audit history.

In **Questions and settings**, select a unit category. All active master questions and answer options start included. Select or clear a whole profile section or pillar, or individual questions. Each question shows **Default** while it inherits the master settings and **Custom** when it has changes for that category. Restoring the master settings clears the override. Open **Settings** to adjust response options, "I don't know" and "Not applicable", indicator settings and the question's assessment rule for that category. **Apply these indicator settings to … too** copies the current settings to the same question in the other category. Response choices remain independent. To add new questions to a draft cycle, add them in the master, publish the framework, then select its new version in the draft cycle. An in-progress cycle takes them with **Add questions from draft**, described below.

After a cycle opens, its questions and settings can still change within its versions, including the assessment criteria. Admins can switch questions or pillars on or off, change answer options and indicator settings, turn **Assess this indicator** on or off, and change the evidence a rule uses: the linked questions, their source values and the Sai Connect data points. Evidence can only come from questions and data points in the cycle's framework version. Saving asks for confirmation. A submitted questionnaire whose unit now has to answer a question that was hidden before is reopened for its convenor. Outside the submission window, those submissions are counted instead; extend the close date, then reopen them from **View Submissions**. If question assessment has already run, the confirmation warns that its results will be replaced. Those runs are kept but marked as superseded, with any pillar and overall grades made from them, and the question assessment must be run again. Each change is recorded in the cycle's audit history as **Changed questions and settings**.

To add a brand new question or answer option to an in-progress cycle, write it in a working draft of the master framework first, then choose **Add questions from draft** on the cycle. This needs publishing permission. Pick the unit category and the draft. The panel lists the active questions and options the draft has that the cycle's version lacks. Questions that depend on other new questions are ticked together. A question whose section, pillar or Sai Connect data point is not in the version cannot be added. After confirmation, the chosen items are appended to the cycle's own published version. The cycle does not move to another version, and nothing already in the version changes, so submitted answers read as before. Published versions accept these additions only. The new items arrive switched off in every cycle that uses the version, this one included. Switch them on in **Questions and settings** and save, exactly as for any other question; a submitted questionnaire that now has a new question to answer is reopened as described above. Cycles created later with the version include them like any other question. The addition is recorded in the framework's audit history as **Added to a published version** and in the cycle's as **Added questions from a draft**. The draft keeps the items, so publishing it later includes them too.

To correct a wrong translation in an in-progress cycle, correct the phrase in a working draft of the master framework, then have it reviewed and approved in the draft's **Translation** tab. On the cycle, choose **Apply translation fixes from draft**. This needs publishing permission. Pick the unit category and the draft, and optionally a language. The panel lists each phrase whose approved wording in the draft differs from what the cycle's version shows, with the same English, giving the wording now and the fix. Tick the fixes to copy. For each question with a chosen fix that already has answers in this cycle, choose what happens to them: **Keep the answers** (the default), **Clear answers not yet submitted**, or **Also reopen submitted questionnaires and clear the answer**. Clearing needs the reopen permission too, and is possible only while the cycle takes answers. The confirmation names the other cycles that use the same version, which show the new wording too; answers are cleared only in this cycle. Only the regional wording of the chosen phrases changes in the published version, so nothing else about it, and no answer that is kept, changes. A reopened questionnaire keeps its submitted revision in its history. The fix is recorded in the framework's audit history as **Applied translation fixes to a published version** and in the cycle's as **Applied translation fixes from a draft**.

Each unit has a separate form in each cycle, starting with its own source snapshot. Answers, progress and submission status stay with the cycle in which they were recorded. Closing a cycle preserves the responses for review. The cycle selector also scopes submissions and audit history. A convenor first sees the newest cycle that accepts answers for their unit. If other cycles also accept answers, a notice above the questionnaire names the cycle being answered and offers **Switch to …** for each of the others, so the convenor can submit against the right cycle. **Change cycle**, in the three-dots **Form options** menu, lists every applicable cycle, including closed ones. Publishing a new master edition archives the previous one, and existing cycles keep their selected versions.

### Organisational snapshot and coverage

1. In **Administration → Organisational snapshots**, choose **Capture a new snapshot** or browse a previous capture. Each capture stores the hierarchy independently and can be reused across draft cycles. In cycle setup, **Unit coverage** lets you choose a saved snapshot or capture a new one for review. Confirm the capture before the portal requests the hierarchy. Enter a snapshot name and optional description during review. **Finalize and save** stores a standalone snapshot. For a cycle capture, select coverage and choose **Finalize and link to cycle**. **Discard capture** drops the preview and preserves existing cycle coverage. Unfinished captures are marked **Awaiting review** and saved snapshots **Finalized**. The register shows hierarchy counts and each linked cycle with its status. Earlier links are labelled **Previous snapshot**. Administrators can delete a saved snapshot that has never been linked, or edit its name and description. The backend requests `GET /api/v1/organisation/orgsnapshot?status=1` from the configured Sai Connect origin. System administrators with the cycle editing permission, or delegated admins with the integration permission, manage the endpoint under **Administration → Integration settings**.

   To tidy the register, an account with the cycle editing permission can choose **Archive** on a saved snapshot and confirm. The snapshot moves to the **Archive** list. Its cycle links, units and history are unchanged, and it can still be selected for a cycle, where it is labelled **Archived**. **Restore** returns it to the main list. Both are recorded in the change history. Apply migration 022 (`npm run db:migrate`) before archiving. Until then, the register shows no archived snapshots and asks for the migration.
2. Review the capture time, counts, hierarchy, comparison and import history. **Regenerate draft snapshot** captures a fresh hierarchy for review. Finalizing it retains eligible selections by permanent unit ID and clears confirmation.

   If an import fails, the portal shows the reason and asks you to try again. Failures include Sai Connect being unreachable or refusing the request, returning an incomplete or inconsistent hierarchy, or storage failing. Nothing already saved changes: snapshots, unfinished reviews, cycle links, coverage and coverage confirmation stay as they were. Linking a snapshot is always a separate, deliberate step, so a failed attempt does not stop a cycle from opening with the snapshot already linked. Each failed attempt is recorded:

   | Attempt | Where the failure is listed |
   | --- | --- |
   | Capture for a cycle, or finalize a cycle capture | The cycle's **Snapshot history** and **Change history**, and **Recent failed capture attempts** in the snapshot register |
   | Capture outside a cycle | **Recent failed capture attempts** in the snapshot register |

   Refusals such as an out-of-date revision, missing permission or invalid input are reported but not recorded as failed imports.
3. Select a national, state or district branch, individual units, or a category across India. A partially selected branch shows a mixed checkbox. A branch selection covers all eligible descendants, including those hidden by a search. New live snapshots contain active organisations. Units in categories without a cycle binding remain visible. To apply a capture, choose the draft under **Link this snapshot to an assessment cycle** and select **Link snapshot to selected cycle**. If the draft already has a snapshot, choose **Replace linked snapshot** and confirm. For the cycle's current capture, choose **Save coverage** after editing. Confirm the displayed totals before opening.
4. An administrator with publishing permission chooses **Open cycle**. This freezes coverage, warns if the reporting period overlaps another cycle of the same level and creates one **NOT_STARTED** assessment per selected unit using its category's pinned framework version. Each assessment is pinned to its captured unit, and its submitted and reopened revisions keep that snapshot. The submission window still controls when a convenor can enter answers.
5. In **Accounts**, assign each local convenor their verified functional-unit Locale ID. Monitoring uses the selected cycle's names, category, districts and states. Current assignments determine access.

| Sai Connect field | Relational mapping |
| --- | --- |
| AdminLevelID and LocaleID | Cycle-specific composite key. The namespaced pair resolves through `unit_crosswalk` to `stable_unit.id`. |
| AdminLevelName | National, state, district or functional unit in `organisation_snapshot.level_kind` |
| ParentAdminLevelID and ParentLocaleID | Composite parent within the same cycle. Both are null for the national record. |
| Name | `organisation_snapshot.name` |
| CategoryName | Samithi or Bhajan/Bhajana Mandali, mapped to `category.code`. The Sai Connect CategoryID is external to the SDF category master. |
| IsActive and EstablishmentDate | Nullable `operational` and `established_on` columns |
| snapshotAt | `captured_at` in UTC |
| success, totalRecords and summary | Validated against all retrieved records before import |
| SDF coverage | `selected` defaults to false. Administrative parents never receive assessments. |

When Sai Connect verifies an identifier change, a system administrator with both configuration and publishing rights can use **Reconcile a changed source identifier** in a draft. Supply the previous and new pairs and the evidence, then regenerate to validate the mapping. A collision between established identities requires investigation. The portal does not merge existing assessments. Corrections to a frozen cycle require a separate authorised change with a recorded reason and preserved historical evidence.

The authenticated portal API accepts these actions with the cycle's external ID in `cycleId`. Draft mutations also require the revision returned by the snapshot review.

| Operation | Portal action |
| --- | --- |
| Create or edit a draft, read cycle details | `saveCycle`, `state` |
| Review hierarchy, validation, comparison and generation history | `organisationSnapshot`, optionally with `compareCycleId` |
| Browse and retrieve standalone captures, create a capture, apply it to a draft with selected unit IDs | `captureLibrary`, `viewCapture`, `captureOrganisation`, `viewCaptureReview`, `finalizeCapture`, `discardCapture`, `applyCapture`, `updateCaptureDetails`, `deleteCapture` |
| Generate or refresh directly from the source | `generateSnapshot`, `regenerateSnapshot` |
| Read or update the hierarchy endpoint | `getOrganisationEndpoint`, `saveOrganisationEndpoint` |
| Reconcile a verified identity | `reconcileSourceIdentifier` |
| Set coverage by permanent unit IDs, confirm, record a readiness check | `saveCoverage`, `confirmCoverage`, `validateSnapshot` |
| Freeze and create assessments atomically | `openCycle` |

Sai Connect has confirmed the hierarchy path and response format. For paged responses the adapter follows same-origin HTTP Link headers with `rel=next`, checking the capture timestamp and total across pages. Missing records are reported as absent, and explicit changes in IsActive are reported separately. The development fixture is `tests/fixtures/organisation-snapshot.json`.

An account with publishing permission can add units to an in-progress cycle, or remove them. In **Unit coverage**, select units from the linked snapshot that are not yet covered, choose **Add N units to this cycle**, and confirm. Each added unit gets a new questionnaire that has not been started. Existing questionnaires and submissions are unchanged. To remove a unit, for example when it asks to be excluded, clear it, enter the reason, choose **Remove N units from this cycle**, and confirm. Its convenor can no longer enter or submit answers. The unit leaves the tracker, dashboards, exports and question assessment, and its question assessment results stop counting. Its questionnaire and answers are kept, so adding it back restores them. At least one unit must stay in the cycle. The rest of the snapshot stays frozen. Additions are recorded in the snapshot history as **Extend coverage**, removals as **Remove units** with the reason. Apply migrations 021 (adding) and 023 (removing) with `npm run db:migrate` first. Until then, the portal asks for the migration.

### Shared review environment

Run `npm run db:migrate`, then `node --env-file-if-exists=.env scripts/seed-review-cycle.js` in the review database. The seed switches the hierarchy source to sample data and prepares **Assessment cycles → Organisation snapshot review → Organisational snapshot**. Rerunning it preserves the reviewer's coverage choices and cycle status. New drafts in this environment receive the example organisations. Do not run it against a live database. At live cutover, set `organisation_service.source_mode` to `live` for `service_code='hierarchy'` before creating the first live cycle. Each existing snapshot retains its source, and sample identities are stored separately from live Sai Connect identities.

For an end-to-end test, include a unit, save and confirm coverage, then open the cycle. The demo convenor accounts for **Samithi A**, **Bhajan Mandali B** and **Samithi C** are **9000000101**, **9000000110** and **9000000103**. Select the review cycle in the convenor portal. Its reference dates describe the reporting period, and it has no submission window restriction.

## Submissions and exports

Open **View submissions** for a cycle under **Assessment cycles**, or open **Submissions**. Office bearers reach the same tracker from their cycle cards.

- The tracker counts every unit covered by the cycle, including units that have never started, so required, submitted, pending and completion figures follow coverage. The tree starts at the viewer's jurisdiction. Search, filter by state, district, category or status, or expand by level to find a unit.
- The reader opens an authorised submitted revision with its frozen questionnaire, recorded responses and any recorded outcomes. Earlier submitted revisions remain available as history.
- During the submission window, authorised admins can choose **Reopen submissions**, select individual units or all matching submissions, and confirm one reason. The convenor can then correct the form. Administrative changes appear under **Change history**.
- **Download Excel** exports the selected frozen revision. **Download all submissions (Excel)** exports the latest submitted revision for every authorised unit in the cycle, including a unit with a subsequently reopened draft. The workbook has the sheets **Question responses**, **Pillar gradation** and **Overall gradation**, and marks unavailable or restricted outcomes.

## Level 1 question assessment

Install or update the assessment tables with `npm run db:question-assessment` before deploying. In a working framework draft, open **Edit indicator → Assessment**, enable **Assess this indicator** and use **Fulfilment rules**. Choose the evidence to assess. Map each single-choice answer to an outcome, configure qualifying option sets for multiple selections, or compare a value with a threshold or range. For multi-select and value rules, define **Fulfilled**, optionally define **Partially fulfilled**, and choose an explicit **Not fulfilled** condition or a fallback for known evidence. New rules flag overlapping matches unless the administrator selects first-match order. **Test this question** runs sample evidence through the same evaluator as the manual assessment. Publish the reviewed edition and select it for the cycle. A cycle can customise the rules and their evidence for its category, before and after it opens.

| Outcome | Meaning |
| --- | --- |
| Fulfilled | The configured expectation is satisfied |
| Partially fulfilled | The intermediate expectation is met |
| Not fulfilled | Known evidence fails the expectation |
| Not applicable | An applicability exclusion applies |
| Unable to assess | Evidence needed for a decision is missing, unknown or conflicting |

Questions with assessment turned off are recorded as not assessed, and an invalid rule is recorded as a configuration error. After the cycle closes or its submission deadline passes, an admin with the assessment criteria or publishing permission selects **Run question assessment** in the cycle's **Next step**. The run assesses submitted revisions in batches of five, using the frozen rules and evidence, and keeps going until none is left. The card shows its progress, and **Stop** ends it after the batch in progress; leaving the page stops it the same way. Running again continues where it stopped, and completed revisions are skipped. There is no scheduled job, so a submitted form can have no outcome yet. Pillar and overall grades build on these outcomes; see [Pillar and overall gradation](#pillar-and-overall-gradation).

## Sai Connect integration

The server supplies the credentials. Paths are relative to `SAICONNECT_BASE_URL`, and requests go only to that HTTPS origin.

| Request | Purpose |
| --- | --- |
| `GET /api/v1/validate-user?userId=…` | Validate a member by Sai Connect ID or registered mobile, with their assignment scopes |
| `GET /api/v1/access/roles?adminLevelID=…` | Designation and custom-role choices for access rules |
| `GET /api/v1/organisation/orgsnapshot?status=1` | Active hierarchy for a new capture |
| `GET /api/v1/organisation/orgsnapshot` | Hierarchy, including inactive organisations, to resolve a viewer's jurisdiction |
| `GET /api/v1/samithis/{id}/profile?fromDate=…&toDate=…` | Unit profile for the reporting period, frozen into the form's source snapshot |
| `GET /api/v1/masters/activities` | Activities for the choice lists configured under **Integration settings**, when a question uses a list. The path can be changed there |
| Configured OTP send and verify paths | SMS sign-in |

The server requests the unit profile using the cycle's reporting dates and checks the returned unit and dates. Under **Accounts**, assign the numeric **Sai Connect Samithi ID** to each local convenor. In **Frameworks → Preview**, an account with Frameworks or Data points permission can load the data of a Samithi, found from its convenor's Sai Connect ID or mobile number or by name in the latest organisation snapshot, for a chosen period to check a mapping, without a cycle or an assessment; see **Convenor preview** under [Framework administration](#framework-administration).

To import the schema 1.0 profile mappings into the master draft, run `node --env-file-if-exists=.env scripts/map-sai-connect.js`. The import removes draft data points outside the profile contract and unlinks their answer mappings. The contract has 121 data points and was last checked against the live response in December 2026: activities are grouped by activity type (`activityProfile[].activityTypeId` and `activityTypeName`, which replaced the wing), and Seva Kendra ownership is `sevaKendras[].isOwnedByLocalTrust` (the registration and ownership type points were removed). The activity centre points are kept although Sai Connect does not send them yet, so they read as unavailable. Review the catalogue under **Frameworks → Sai Connect Data Points** and use the usual publishing workflow. Paths such as `officeBearers[].designationName` select that field from each row in API order.

Choose a Sai Connect data point as the **Answer source** on a question or a nested answer, for example `membershipProfile.gentsYouth`. The portal displays the value read-only and marks an absent value as unavailable. A record list linked to a list data point, such as `officeBearers`, shows one row for each row Sai Connect sends, in its order, and convenors cannot add or remove rows; its starting entries, minimum rows and unique entries are not used. In each row, a value Sai Connect supplies is read-only, and so is a field linked to a column of the same list, such as `officeBearers[].designationName`, even where that row leaves it blank. The convenor answers the other fields of each row, and the server keeps the supplied values whatever is sent. With no rows, or nothing left to answer, the whole list is read-only. **Preview answer**, the framework **Preview** and the indicator evidence preview read their sample data the same way, so a linked question there shows read-only values, or **Unavailable from Sai Connect** until sample data is entered. In **Preview answer**, sample rows are entered with the fields of the question being previewed, and a sample value for a linked column is read by every question linked to that column of the list. The source snapshot is saved with the assessment, and submitted revisions retain their original values.

Under **Administration → Integration settings**, **Choice lists from Sai Connect** groups the activity types of the activity master into named lists. A single select, dropdown or multi select field in a record or group adds a list's active activities after its own choices: under its **Answer choices**, choose the list in **Add choices from Sai Connect**, which shows the activities the list adds. The field stores the list as `activityMasters.<code>`, for example `activityMasters.spiritual`. It still needs at least one choice of its own, such as Other, for when Sai Connect is unavailable. Publishing, and **Add questions from draft**, refuse an answer whose list is inactive or not configured. **Preview answer** and the framework **Preview** add the activities to sample data, so they show without loading a Samithi. Until the lists are first saved, four defaults apply, matching the activity types offered before the lists were configurable: `spiritual` (activity type 1), `education` (2), `service` (3) and `others` (6). Lists name activity types by their Sai Connect ID, so a renamed type stays in its list. **Check with Sai Connect** reads the endpoint being edited and shows the activities each list adds. A saved list keeps its code and can be deactivated but not removed; an inactive list adds no activities. A Samithi's lists are captured with its Sai Connect data when its form is first opened in a cycle, so a change reaches only the forms opened after it. The lists are stored in `portal_setting` (migration 024), changes are recorded in **Change history**, and they are managed by the same administrators as the hierarchy endpoint.

## Pillar and overall gradation

Apply migrations 026, 027 and 028 (`npm run db:migrate`) before deploying. Managing framework drafts, publishing and saving cycles read the tables of 026. Migration 027 is needed to save a rule that combines AND and OR, and 028 to finalise grades; until it is applied, every grade reads as a draft.

Pillar gradation (Level 2) grades each pillar from the indicator outcomes of question assessment. Overall gradation (Level 3) grades the unit from its pillar grades and any indicators included directly. The grades are A, B and C. A result can also be **Not applicable**, **Unable to determine** (outcomes that could not be assessed could change the grade), **No matching grade** (no rule is satisfied and there is no fallback) or **Not graded**. No numerical score is calculated.

**Master defaults.** In a working framework draft, open **Gradation** and choose a category. Each category has its own rules, and **Copy from another category** starts from another category's. Under **Pillars**, choose which pillars are graded and which count in the overall grade. The unit profile is listed there too and is graded exactly as a pillar once switched on: it starts **not graded** and not counted in the overall grade, for every existing version and cycle, so existing grades are unchanged until an editor ticks **Graded** (and, separately, **Counts in overall grade**). A graded profile takes its own or the default pillar rules, and its questions feed it when they have **Assess this indicator**, a fulfilment rule and **Use in the pillar grade**; master drafts and a cycle's **Questions and settings** can set these. Once it counts in the overall grade, overall conditions on pillars, such as the number of pillars graded A, count it, and an overall rule can name its grade. Its grade appears with the pillar grades in the submission reader and the **Pillar gradation** sheet; a profile that is not graded leaves no result there. Profile questions can still be included directly in the overall grade instead. The default pillar rules apply to every graded pillar without its own. The overall rules grade the unit. Each grade has one rule of up to 20 conditions, listed as numbered sentences with **View**, **Edit** and **Remove**. Under **Join conditions**, choose **AND / OR between conditions** and then AND or OR between each pair, or **At least N of these conditions**. AND is read first: conditions joined by AND form a group, shown in its own box, and the rule is met when every condition of any one group is met. For example, 1 AND 2 OR 3 means (1 AND 2) OR 3. The grades take an execution priority: the first satisfied rule gives the grade. The fallback is None unless it is set to Grade C. Findings, with a recommendation and responsibility, follow a result or a condition being met or not. **Test these rules** runs sample outcomes through the same evaluator as the runs. Errors block saving and publishing. Combinations that no rule covers raise a warning only. A new draft of the same framework starts with a copy of the rules. A published or archived version's rules can also be changed by an account with both the assessment criteria and publishing permissions, because cycles may already grade with them. Saving first names the cycles that use these defaults for the category, those without rules of their own and not archived, and asks to confirm; grades they have already been given at an affected level are then marked superseded, with **Master gradation rules changed** in each cycle's history, and the gradation must be run again. Cycles with their own rules and archived cycles are not affected. Without publishing permission, a published version's rules are read-only.

**Cycle rules.** For each category, a cycle uses its bound version's defaults until it takes its own copy in the fourth setup step, **Gradation**. The copy can start from the master defaults, another category in the cycle, an earlier cycle of the same level, or blank. **Use the master default rules** removes it. The rules are checked against the cycle's own questions and settings, and saving the cycle reports rules that its question changes have made unusable. Editing needs the assessment criteria permission. Archived cycles keep their rules.

**Runs.** The levels run in order, each from the cycle's **Next step**: **Run pillar gradation** once every submitted revision that question assessment applies to is assessed, then **Run overall gradation** once pillar gradation is complete. The server refuses a level whose previous level is not complete, and says how many revisions are left. A run continues in batches until none is left, as for question assessment. A category without rules for the level is named and left out, and the card counts its submissions under **No rules** in **Details**. Each run stores the grades, the outcomes and settings it used, the trace of each rule and the findings. If a cycle's rules change after a run, saving asks for confirmation, and the affected grades are kept but superseded. Pillar settings and rules affect both levels, and overall rules only the overall grade. Question outcomes that are superseded take their grades with them. Run the gradation again to replace them.

A revision that fails to process is set aside, with the reason recorded on its run, and the rest of the queue continues. The card shows how many were set aside, and **Retry set-aside revisions** queues them again once the cause is fixed. Set-aside revisions keep the next level waiting until a retry processes them. Question assessment runs work the same way.

**Draft and final grades.** Grades from a run are drafts. Once every submitted revision a level applies to is graded, **Finalise pillar grades** in the cycle's **Next step** makes that level's grades final for the whole cycle, after a confirmation; **Finalise overall grades** follows once the pillar grades are final. Pillar grades can be finalised while overall gradation is still running. Finalising changes who sees the grades, not what they are: runs and rule changes stay allowed, and a rerun or superseded grades put the level back to draft. **Reopen pillar grades** or **Reopen overall grades** in **More** puts final grades back to draft on purpose, with a reason recorded in the cycle's history; reopening pillar grades reopens the overall grades too. Finalising needs the same permission as running the gradation (migration 028).

**Who sees grades.** The submission reader lists the pillar and overall grades with their findings, and the workbook fills its **Pillar gradation** and **Overall gradation** sheets. Portal accounts see them with **View dashboards**, as for question outcomes, with **(draft)** beside grades that are not final. Sai Connect viewers see final grades only, and only where **Settings → Pillar and overall grades** is on for their level. Convenors do not see grades.

## Architecture

The React application sends every request as JSON to `POST /api/portal`, with an `action` property. Vite mounts the same handler locally that Vercel runs in production. The handler resolves the session, then delegates to the local and admin workspace or to the Sai Connect member workspace. The server checks permissions and scope on every request and derives the permitted units itself. A selected `accessMode` identifies the grant the user chose.

| Area | Actions |
| --- | --- |
| Sign-in and workspace | `requestOtp`, `verifyOtp`, `verifyPassword`, `state`, `logout`, `questionLanguage` |
| Settings | `portalSettings`, `savePortalSettings`, `languageGaps`, `maintenance` and `issueAdminCode` (system administrators), and `languages`, which needs no sign-in |
| Questionnaire | `confirm`, `answer`, `skip`, `clear`, `submit` |
| Submissions | `trackerCycles`, `cycleTracker`, `submissionDetail`, `workbookRevisions`, `reopenSubmissions`, `reopenForm`, `viewResponse`, `exportReport` |
| Framework | `saveMasterDefinition`, `deleteMasterQuestion`, `deleteMasterDataPoint`, `saveConfig`, `restoreConfig`, `cloneFramework`, `publishConfig`, `manageMasterDraft`, `masterVersions`, `cycleMaster`, `translationList`, `saveTranslation`, `approveTranslations`, `previewUnits`, `previewConvenor`, `previewSaiConnect`, `gradation`, `saveGradation`, `savePublishedAssessment` |
| Cycles and assessment | `saveCycle`, `setCycleLanguages`, `cycleLanguageGaps`, `translationFixes`, `applyTranslationFixes`, `runQuestionAssessment`, `cycleGradation`, `saveCycleGradation`, `runGradation` and the snapshot actions listed under [Assessment cycles](#assessment-cycles) |
| Accounts and access | `saveAccount`, `accessConfiguration`, `accessCatalogue`, `saveAccessRule`, `deactivateAccessRule`, `saveAccessRole`, `saveAccessAdmin`, `issueMemberCode` |

A failed request returns an HTTP status and `{"error": "<message>"}`. A 409 that means the caller's copy is out of date, because another session saved first or the edition changed, also carries `"stale": true`. Item edits are checked against the item, not the whole draft: `saveMasterDefinition`, `deleteMasterQuestion` and `deleteMasterDataPoint` with `opened` (the item as the editor opened it), and `saveConfig` with `definition` (`key`, `item`, `isNew`, `opened`) or `order` (`key`, `ids`, `previous`) instead of `catalog`, are saved onto a newer draft when that item, or that list's order, is unchanged apart from its translations, and keep the newer draft's translations. `saveTranslation` with `base`, and `approveTranslations` with `base` on each phrase (each the phrase's `english`, `text` and `status` as shown), do the same for phrases. Without these, any newer draft makes the request stale, as before. The framework editor reloads the latest state when it receives one. The Translation editor also reloads, but keeps the translator's unsaved wording and marks any phrase that changed. Other 409 responses, such as an indicator number already in use, leave the edit open for correction.

A failed hierarchy import from `captureOrganisation`, `finalizeCapture`, `generateSnapshot` or `regenerateSnapshot` returns 422, 500 or 503 with a message ending "Existing snapshots and cycle links are unchanged. Please try again." The failure is recorded after the request's transaction rolls back, so its receipt is not kept. A retry with the same request key runs again. For a cycle, the record is a `snapshot_import` row with outcome `Failed` plus a `CYCLE` audit event. Outside a cycle, it is an `ORGANISATION_CAPTURE` audit event with object ID `hierarchy-import`. `captureLibrary` returns the five most recent failures as `failures`.

Retried writes are safe. The portal records idempotency keys for submission, publication, manual assessment and gradation runs, and snapshot captures, links and generations. Each receipt is keyed by actor, operation and intent, hashes the request contents and references the committed MariaDB record. The browser retains a pending key across refreshes. Failed transactions roll back their receipt and business writes together. Completed receipts are eligible for bounded cleanup after 90 days during subsequent writes. Assessment revisions and published framework versions keep their own uniqueness constraints. Draft saves use revision checks, so simultaneous edits cannot overwrite one another.

| Path | Contents |
| --- | --- |
| `api/portal.js` | Vercel function entry |
| `server/portal.js` | HTTP handling, sessions and sign-in |
| `server/workspace.js` | Local and admin dispatcher: permissions, frameworks, translations, accounts, questionnaire saves, submission and reopening |
| `server/sai-workspace.js`, `sai-access.js`, `sai-login.js`, `review-admin-login.js` | Sai Connect member workspaces, access rules, admin roles and profiles, member and admin sign-in |
| `server/store.js`, `catalog-store.js`, `form-store.js`, `framework-editions.js` | MariaDB persistence for accounts, framework editions, forms and named drafts |
| `server/cycles.js`, `cycle-window.js`, `cycle-questionnaire.js` | Cycle setup, submission window and per-cycle question settings |
| `server/organisation-snapshot.js`, `organisation-source.js`, `organisation-sample.js` | Hierarchy capture, coverage and opening, the Sai Connect hierarchy adapter and the synthetic sample |
| `server/sai-connect.js`, `sai-connect-catalog.js`, `sai-assignment-catalogue.js` | Unit profile and activity master, profile data-point catalogue, assignment catalogue |
| `server/submission-tracker.js` | Coverage-based tracker, cycle cards and submission reader queries |
| `server/question-assessment-job.js`, `question-assessment-store.js` | Level 1 runs and rule storage |
| `server/gradation-store.js`, `gradation-admin.js`, `gradation-job.js`, `gradation-results.js`, `grade-finalisation.js`, `cycle-progress.js`, `job-isolation.js` | Pillar and overall gradation rules, their editing, runs and reported grades, draft and final grades, and setting aside failed jobs |
| `server/definitions.js`, `question-languages.js`, `presentation.js`, `fixtures.js` | Catalogue validation, translation status, browser projections and the demo roster |
| `server/idempotency.js`, `database.js`, `config.js`, `request-timing.js` | Request receipts, connection pool and transactions, configuration and `Server-Timing` |
| `src/App.jsx` | Sign-in, workspace selection and convenor pages |
| `src/Assessment.jsx`, `Fields.jsx`, `useAnswerQueue.js`, `framework.js` | Questionnaire, answer inputs, save queue and the validation, conditions and progress shared with the server |
| `src/FrameworkAdmin.jsx` | Administration workspace and framework editor |
| `src/CycleAdmin.jsx`, `CycleCard.jsx`, `CycleQuestions.jsx`, `OrganisationSnapshot.jsx`, `src/data/cycle-stage.js` | Cycle list and cards with their stage, cycle setup, questions and settings, snapshots and coverage |
| `src/SubmissionHistory.jsx`, `SubmissionReader.jsx`, `submission-workbook.js`, `submission-export.js` | Tracker, reader, Excel workbook and print or PDF export |
| `src/QuestionAssessment.jsx`, `src/data/question-assessment.js` | Rule editor and evaluator |
| `src/GradationRules.jsx`, `GradationAdmin.jsx`, `CycleGradation.jsx`, `src/data/gradation.js` | Gradation rule builder, master and cycle gradation, and the shared evaluator |
| `src/SaiAccessAdmin.jsx`, `Translations.jsx`, `IntegrationSettings.jsx` | User access, translation and hierarchy endpoint settings |
| `src/data/` | Permissions, roles, languages, the V1.3 import files and shared helpers |
| `db/migrations/`, `db/mariadb/` | Numbered migrations 001–028 and repeatable installers |
| `scripts/` | Database setup, migration runner, installers, review seeds, Sai Connect mapping import and operator codes |
| `tests/` | `node:test` suites |
| `public/media/SOURCES.md` | Sources of the centenary greeting artwork |

## Storage

The portal reconstructs questionnaires from the database rows for each published edition. A unit needs a selected snapshot entry for its cycle and a matching category binding to start an assessment. Response keys are stable question, option and field IDs. Final submission freezes the responses, and reopening keeps the prior answers and source snapshot.

| Entities | Contents |
| --- | --- |
| `framework`, `category`, `framework_version` | Category identity, working drafts and published editions |
| `master_entity`, `version_definition`, `definition_source` | Stable entity IDs, versioned definitions with display order, and source bindings |
| `translation_key`, `translation_entry`, `translation_release`, `translation_release_locale` | Imported shared wording by key, locale and release |
| `indicator_classification`, `indicator_setting`, `indicator_input` | Indicator settings and individual input links |
| `question_assessment_rule` and its child tables, `cycle_answer_options` | Level 1 rules for the master and cycle overrides, and cycle answer-option settings |
| `evaluation_run`, `evaluation_job`, `question_assessment_result`, `question_assessment_trace`, `question_assessment_batch` | Assessment runs, outcomes and traces |
| `grade_config` and its child tables, `pillar_grade_result`, `overall_grade_result`, `grade_input`, `grade_trace`, `grade_condition_trace`, `grade_finding`, `grade_batch` | Gradation rules for the master and cycles, and grades with their inputs, traces and findings |
| `assessment_cycle`, `cycle_framework` | Cycle dates, status, questionnaire settings and category bindings |
| `organisation_capture`, `organisation_capture_review`, `snapshot_import`, `organisation_snapshot`, `snapshot_change`, `organisation_service` | Captured hierarchies, reviews, cycle snapshot generations and coverage, and the hierarchy endpoint |
| `stable_unit`, `unit_crosswalk` | Permanent unit identity and source-key aliases |
| `assessment`, `assessment_revision`, `response`, `source_snapshot` | Pinned version, revisions, answers and original source data |
| `app_user`, `app_role`, `role_permission` | Portal identities, admin roles and their permissions |
| `sai_permission_rule`, `sai_admin_profile`, `sai_admin_role`, `admin_role_translation_language`, `sai_login_challenge` | Sai Connect access rules, delegated admins, translation languages, OTP challenges and member codes |
| `audit_event`, `idempotency_record`, `sdf_schema_migration` | Change history, request receipts and migration receipts |
| `questionnaire_archive` | Original convenor, assessment and prior-result records from the pre-V1.3 questionnaire |

The views `cycle_participant` and `convenor_organisation` link a cycle's selected units to their districts and states, and local convenor accounts to their units.

## Run and deploy

Use Node.js 22.13 or later. The Vite development and preview servers mount the same API handler as Vercel.

```sh
npm ci
npm run dev:local
```

Local development and preview use the MariaDB connection configured in the ignored root `.env`. **That database may be shared, and a local session writes to it.** Check the target before testing a change that saves data. Vercel reads the same variable names from its deployment environment.

| Server variable | Required | Purpose |
| --- | --- | --- |
| `MYSQL_HOST`, `MYSQL_DATABASE`, `MYSQL_USER` | Yes | Database host, schema and login |
| `MYSQL_PORT`, `MYSQL_PASSWORD` | | TCP port (default 3306) and password |
| `MYSQL_SSL_CA` | | PEM certificate authority for a verified TLS connection |
| `SESSION_SECRET` | Yes | At least 32 characters. Signs sessions, sign-in challenges, operator codes and member codes. |
| `ADMIN_PASSWORD` | For password sign-in | Shared password for the system administrators in `SYSTEM_ADMIN_PHONES` only |
| `SYSTEM_ADMIN_PHONES` | For system administrators | Their 10-digit mobile numbers, separated by commas. `npm run db:setup` gives each an active administrator account. Only these numbers use the password; without the setting, nobody does. |
| `SAICONNECT_BASE_URL`, `SAICONNECT_API_KEY` | For Sai Connect | HTTPS origin and service credential |
| `SDF_TESTING_MODE` | | `true` for administrator-issued member codes and the isolated demo. Unset or `false` (the default) sends members a one-time password by SMS. |
| `SDF_DB_SETUP` | | `false` stops Vercel production builds from setting up the database. `true` lets a preview build set up its own database. See below. |
| `OTP_API_URL`, `OTP_API_KEY` | For SMS sign-in | The 24x7sms `SendSMS.aspx` HTTPS address and API key |
| `OTP_SENDER_ID`, `OTP_TEMPLATE_ID` | For SMS sign-in | The DLT-approved sender ID and template ID |
| `OTP_SERVICE_NAME` | | `TEMPLATE_BASED` (default) |
| `OTP_MESSAGE_TEMPLATE` | | The approved message, with `{#num#}` once where the code goes. Defaults to the SDF template. |
| `SAICONNECT_ROLES_LIVE` | | `false` selects the sample assignment catalogue and the isolated demo. Vercel production always uses the live catalogue. |

Vite copies the `MYSQL_*` settings, `SESSION_SECRET`, `ADMIN_PASSWORD`, `SYSTEM_ADMIN_PHONES`, `SAICONNECT_BASE_URL`, `SAICONNECT_API_KEY`, `SDF_TESTING_MODE` and the `OTP_*` settings from `.env` into the local server. Set the other variables in the shell environment when running locally. Restart the server, or redeploy on Vercel, after changing a setting.

Apply schema changes when provisioning or upgrading a database. Each command uses the database configured in `.env`. Requests at runtime need only data permissions. The historical V1.3 SQL seed in [`SDF_Relational_Database_V2/`](CONTEXT_SDF_Codex_Handover/SDF_Relational_Database_V2/README.md) is for reference only. The portal loads published questionnaire editions from MariaDB, and sign-in is unavailable on an unprovisioned database.

| Step | Command | Notes |
| --- | --- | --- |
| 1 | `npm run db:migrate` | Applies migrations 001–028 in order. It verifies the hash of each applied script and records each completed statement in `sdf_schema_migration`. The login needs permission to create views and triggers. |
| 2 | `npm run db:question-assessment` | Repeatable. Required, because catalogue reads and request receipts use its tables. |
| 3 | `npm run db:translation-scope` | Repeatable. Creates the translation-language tables and copies existing language assignments on the first run. |
| 4 | `node --env-file-if-exists=.env scripts/install-starter-records.js` | Repeatable. Adds the starter records a new database needs, where missing: the portal languages, a published translation release (every framework draft points to one), the indicator classification names and order, and an active administrator account for each number in `SYSTEM_ADMIN_PHONES`. Existing records are unchanged. |

`npm run db:setup` runs the four steps in order. It first reports the migrations still to apply, the missing assessment and translation tables and the missing starter records. Afterwards it checks that every migration is recorded and every table and starter record exists. Each step skips what is already in place, so it is safe to rerun. `npm run db:setup -- --check` reports without changing anything.

Vercel runs `npm run db:setup` before every production build. A new database receives its tables and starter records on the first deployment, so its system administrators can sign in, and a merged migration is applied when it is deployed. If the setup fails, the build stops and the previous deployment stays live. Preview builds skip it, so a pull request never changes the database before it is merged. Set `SDF_DB_SETUP=true` for a preview environment with its own database, or `SDF_DB_SETUP=false` to turn it off and run the steps by hand. Because the build uses the deployment's `MYSQL_*` login, that login needs the permissions of step 1.

Apart from the starter records, the setup creates tables only. The database itself must exist, created with `CHARACTER SET utf8mb4` (the tests use `COLLATE utf8mb4_bin`); on an empty database with another character set, the setup stops. Catalogue imports and unit selection are separate from schema changes.

**Moving to a new database.** `npm run db:copy-configuration -- --to <database>` prepares another, unused database on the same server from the one in `MYSQL_DATABASE`, with the same login. It runs the setup on it first: tables, starter records and an administrator account for each number in `SYSTEM_ADMIN_PHONES`, named as in the source where the source knows the number. Then it copies, in one transaction: the admin access (portal roles with their permissions and translation languages, Sai Connect admin profiles with their roles and languages, and the Sai Connect access rules), the settings and integrations (the **Settings** tab, the Sai Connect choice lists and the hierarchy endpoint), the language and indicator classification names, and the categories with their frameworks, without versions. Each framework keeps its English label. Framework versions, which hold the questions, indicators, pillars and data points, are not copied, nor are cycles, submissions, results and change history, which depend on them. A target that already has roles, admin profiles, settings, live access rules, categories, frameworks or cycles is refused, and nothing is copied. `--frameworks` copies only the categories and frameworks, to a target that has none, for a database copied before they were included. `--check` lists what would be copied without changing anything. The copy is recorded in the target's change history. Afterwards, set `MYSQL_DATABASE` in the Vercel production environment to the new database and redeploy.

`--rest` then copies, in one transaction, what that copy leaves out apart from the questionnaire, assessment cycles and framework versions. **Admin accounts:** every portal account with the admin role, by its number; other portal accounts stay behind, and a number that already has an account in the target is left unchanged. **Organisational snapshots**, with their units and those units' identities, matched by their Sai Connect key, to a target that has no snapshots or unit aliases of its own; whoever took a snapshot is recorded by number only, with no role and no sign-in rights. **Sai Connect data points:** the data points of each level's framework (the master framework of Samithis and Bhajan Mandalis, and the District, State and National frameworks), from its published version (or its working draft when it has none), into the same framework's working draft in the target, with their translations. Other frameworks' versions, such as a Bhajan Mandali framework of its own from before the two shared the master, are not used by new cycles and stay behind. Start that draft with **New blank draft** first; a draft that already has data points is left alone. The data points are saved as the portal saves a draft, after the same validation. Calculated data points stay behind, because they are calculated from questions. Sai Connect admins in the source but not in the target are listed, to be added in **User access**. Change history stays behind. Run it with `--check` first to see what would be copied: `npm run db:copy-configuration -- --to <database> --rest --check`.

For the database tests, set `MYSQL_TEST_HOST` to a disposable MariaDB server. The tests also accept `MYSQL_TEST_PORT` (3306), `MYSQL_TEST_USER` (root) and `MYSQL_TEST_PASSWORD` (empty). The login must be able to create and drop databases. Each database test creates a randomly named `sdf_test_*` database, migrates it and removes it on completion. Without `MYSQL_TEST_HOST`, those tests fail and the others still run.

| Command | Database used |
| --- | --- |
| `npm test` | The server named by `MYSQL_TEST_HOST` in the shell |
| `npm run db:test:up`, then `npm run test:docker` | A local MariaDB 11.4 container from `docker-compose.test.yml`, on `127.0.0.1:3307`. Its data is held in memory. `npm run db:test:down` removes it. Requires a running Docker engine, for example `colima start`. |
| `npm run test:env-db` | The MariaDB server in `.env`. Use it only when that server is a test server. The tests receive only its `MYSQL_*` settings, never the Sai Connect key, and leave the `MYSQL_DATABASE` schema untouched. |

```sh
npm run build
npm run preview
```

| Suite | Covers | Needs MariaDB |
| --- | --- | --- |
| `organisation-source` | Hierarchy validation, pagination and shared downloads | No |
| `permissions` | Permission catalogue entries | No |
| `translation-conflicts` | Keeping unsaved translation work after another session saves | No |
| `question-assessment` | Evaluator, evidence sources and calculations, plus one run test | One test |
| `question-workflow` | Cycle answer overrides, clearing, workbook and request keys, plus one receipt test | One test |
| `access-review` | Sai Connect grants, scopes, tracker, detail, exports and reopening | Yes |
| `organisation` | Snapshots, coverage, opening, failed imports, review seeds and unit transfers | Yes |
| `portal` | Sign-in, roles, versions, submissions, translations, cycles and named drafts | Yes |
| `migration` | Language migration and imported catalogue | Yes |

Vercel builds with `npm run build`, serves `dist` and runs `api/portal.js` in Mumbai (`bom1`) alongside the MariaDB host in AWS Mumbai (`ap-south-1`). If the database moves, update `regions` in `vercel.json`. The build does not change the database schema. The `main` branch is connected to the Vercel deployment, so make changes on a feature branch and merge only when they are ready for release.

## Handover documentation

The handover material is in [`CONTEXT_SDF_Codex_Handover/`](CONTEXT_SDF_Codex_Handover/).

| Location | Contents |
| --- | --- |
| [`AGENTS.md`](CONTEXT_SDF_Codex_Handover/AGENTS.md) | Mandatory working rules for anyone changing the project |
| [`context_dum/`](CONTEXT_SDF_Codex_Handover/context_dum/README.md) | The current portal handover: workflows, API and access, MariaDB, questionnaire and assessment, operations. Start with its README. |
| [`docs/`](CONTEXT_SDF_Codex_Handover/docs/01-functional.md) | Earlier functional requirements, lifecycle, rules, translation, integration and delivery notes, and the [scope decisions](CONTEXT_SDF_Codex_Handover/docs/08-decisions.md) |
| [`SDF_Relational_Database_V2/`](CONTEXT_SDF_Codex_Handover/SDF_Relational_Database_V2/README.md) | The original relational design, V1.3 seed and translation matrix, kept for reference |
