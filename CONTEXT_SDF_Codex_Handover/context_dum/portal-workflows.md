# Portal workflows

## People and access

| Person | Entry point and scope |
| --- | --- |
| Unit convenor | After sign-in, selects an eligible unit or cycle, checks the reporting period and confirms the profile before answering. A unit submission grant supports viewing that unit’s submitted response. |
| District, state or national viewer | Uses the office bearer Submissions workspace. Cycle cards lead to the tracker. The tree starts at the granted level and shows covered descendants. Counts, filters and reads use the server-resolved jurisdiction. |
| System or delegated administrator | Uses Administration. Available tabs and actions depend on grants. A named admin role bundles permissions. An active profile binds the person’s name, numeric Sai Connect ID and registered mobile to assigned roles. |
| Translator | Edits translations within the languages assigned to that person. The same reusable role can be assigned to different people with different language selections. Publication requires its own permission. |

**Accounts** manages local portal identities. **User access** manages Sai Connect access rules, reusable admin roles and individual admin profiles. A member designation grants questionnaire or viewer access when it matches an enabled rule. Creating a delegated admin profile is a separate operation. Check the permission catalogue for the action and scope text shown to the administrator, including which permissions can be delegated. [Access editor](../../src/SaiAccessAdmin.jsx) · [Permission catalogue](../../src/data/permissions.js) · [Server access checks](../../server/sai-access.js)

## From draft to submission

1. In **Frameworks**, edit a draft, configure questions and indicators, and maintain English source wording and regional translations. Publication creates a version that can be bound to a cycle. [Framework editor](../../src/FrameworkAdmin.jsx) · [Edition handling](../../server/framework-editions.js) · [Translations](../../src/Translations.jsx)
2. In **Assessment cycles**, set cycle details, configure included questions and cycle-specific settings, then choose unit coverage. This third step combines selecting or capturing an organisational snapshot with confirming participating units. The questionnaire’s **reporting period** identifies the period described by the answers. The **submission window** controls when those answers can be submitted. [Cycle setup](../../src/CycleAdmin.jsx) · [Cycle question settings](../../src/CycleQuestions.jsx) · [Window checks](../../server/cycle-window.js)
3. A convenor confirms state, district and Samithi or Bhajan Mandali details. All three confirmations must be affirmative to proceed. The form uses the cycle’s coverage, category and questionnaire. Changes to a draft are saved with revision checks. Review leads to submission and a frozen revision. [Convenor screens](../../src/App.jsx) · [Draft storage](../../server/form-store.js)
4. Open **View submissions** from a cycle or enter through **Submissions**. The tracker includes covered units that have never started. Required, submitted, pending and completion figures derive from covered units, so starting from submitted records alone would undercount. Search, filter or expand by level to locate a unit. [Tracker UI](../../src/SubmissionHistory.jsx) · [Coverage queries and aggregation](../../server/submission-tracker.js)
5. The read-only reader opens an authorised revision with its frozen questionnaire, recorded responses and available outcomes. Authorised administrators can reopen eligible submissions individually or in bulk with a reason. Earlier submitted revisions remain available as history. Change history records supported operations, actors and times in audit events. [Submission reader](../../src/SubmissionReader.jsx) · [Reopen and audit operations](../../server/workspace.js)

For a delegated admin, granting a reopen or workbook permission also has a jurisdiction requirement. Verify the member’s active viewer assignment and the cycle’s covered units when troubleshooting a missing row or action. [Permission scope descriptions](../../src/data/permissions.js)
