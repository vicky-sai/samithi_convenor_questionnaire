# Portal API and Sai Connect

## Browser to portal

The browser sends JSON by `POST /api/portal`. The `action` property selects the operation. Authenticated calls carry the HTTP-only session cookie. A selected `accessMode` identifies the grant the user chose. The server verifies the grant and derives the permitted units. Client-side filtering alone cannot enforce access. Failures carry an HTTP status and an `error` message. A 409 caused by an out-of-date revision also carries `stale: true`; the framework editor then closes the edit, reloads the latest editions and asks the user to make the change again. The Translation editor reloads the latest wording, keeps the translator's unsaved text and marks phrases another session changed. A 409 without `stale`, such as an indicator number already in use, keeps the edit open for correction. [Browser client](../../src/api.js) · [HTTP and session handling](../../server/portal.js)

| Flow | Representative action names |
| --- | --- |
| Sign-in and workspace | `loginOptions`, `requestOtp`, `verifyOtp`, `verifyPassword`, `state`, `logout` |
| Framework and cycle | `saveMasterDefinition`, `publishConfig`, `saveTranslation`, `saveCycle`, `captureOrganisation`, `finalizeCapture`, `openCycle` |
| Questionnaire | `confirm`, `answer`, `submit` |
| Tracker and reading | `trackerCycles`, `cycleTracker`, `submissionDetail`, `workbookRevisions` |
| Administration | `issueMemberCode`, `reopenSubmissions`, `runQuestionAssessment` |

For example, the viewer sends `{"action":"cycleTracker","cycleId":"<cycle-code>"}` in the selected workspace. Cycle cards return summaries. Opening an individual submission requests its detail separately. Trace an action in the [local/admin dispatcher](../../server/workspace.js) and the [member dispatcher](../../server/sai-workspace.js). The browser adds a body-level `requestKey` for protected mutations. See [retry semantics](mariadb.md).

## Portal to Sai Connect

The server supplies the provider credentials. Keep bearer keys, member identifiers, challenges, cookies and real provider responses out of handover examples. The paths below are relative to the configured Sai Connect service.

| Method and path | When and why |
| --- | --- |
| GET `/api/v1/validate-user?userId=…` | Validates a member by six-digit numeric Sai Connect ID or ten-digit registered mobile. The identifier parser accepts an Indian mobile with the +91 prefix. The response supplies the member and assignment scopes. [Provider adapter](../../server/sai-login.js) · [Identifier parsing](../../src/data/sai-access.js) |
| GET `/api/v1/access/roles?adminLevelID=…` | Populates designation and other-role choices in live access rule configuration. Rule matching uses the type and provider ID at the configured level. [Role catalogue](../../server/sai-assignment-catalogue.js) |
| GET `/api/v1/organisation/orgsnapshot?status=1` | Captures active organisational locations for cycle coverage. The configured hierarchy path is used. The adapter checks response consistency and follows same-origin pagination. [Hierarchy source](../../server/organisation-source.js) |
| GET `/api/v1/organisation/orgsnapshot` | Omits the status filter for viewer jurisdiction, including locations that are now inactive. Historical reporting still uses the cycle snapshot. [Member workspace](../../server/sai-workspace.js) |
| GET `/api/v1/samithis/{id}/profile?fromDate=…&toDate=…` | Loads source data for the mapped unit and reporting period. The adapter checks the returned unit and dates before freezing configured data. [Profile integration](../../server/sai-connect.js) |
| GET `/api/v1/masters/activities` | Loads activity choices when the questionnaire references the activity master. [Profile integration](../../server/sai-connect.js) |
| POST to configured OTP send and verify paths | Used in provider OTP mode. Provider paths are deployment settings. [Authentication adapter](../../server/sai-login.js) |

## Identity and jurisdiction

Sai Connect levels are **1 unit, 2 district, 3 state and 4 national**. A validated identity must match an active portal access rule. If multiple eligible assignments exist, the member chooses the role and scope after verification. A unit grant leads to its questionnaire. Viewer grants lead to scoped submissions. The viewer path can display the signed-in member before loading cycle cards. Concurrent hierarchy reads can share the in-flight download while resolving each member’s grants separately. [Access matching](../../server/sai-access.js) · [Member workspace](../../server/sai-workspace.js) · [Hierarchy download](../../server/organisation-source.js)

Admin sign-in checks the local account or active delegated profile and uses the server-configured admin password. Real-member review mode supports privately issued, expiring single-use codes. The isolated demo flow and provider OTP flow have separate checks. Verify the configured mode before diagnosing a sign-in failure. [Portal sign-in branches](../../server/portal.js) · [Delegated profile lookup](../../server/review-admin-login.js) · [Mode configuration](../../server/config.js)
