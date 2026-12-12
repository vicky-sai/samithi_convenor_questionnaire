# Development and operations

## Run locally

Use Node.js 22.13 or later. Install the lockfile dependencies with `npm ci` and start the application with `npm run dev:local`. It binds to loopback and mounts the real portal API. Local and hosted instances both connect to their configured MariaDB. A local process using a shared database can modify shared records. Check the intended target before exercising a write. [Package commands](../../package.json) · [Local API mount](../../vite.config.js)

| Setting | Purpose |
| --- | --- |
| `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_DATABASE`, `MYSQL_USER`, `MYSQL_PASSWORD`, optional `MYSQL_SSL_CA` | MariaDB connection and optional CA. The default port is 3306. |
| `SESSION_SECRET` | Session signing. The server requires at least 32 characters. |
| `ADMIN_PASSWORD` | Server-supplied password for password-based admin sign-in. |
| `SAICONNECT_BASE_URL`, `SAICONNECT_API_KEY` | Server-side provider origin and credentials. |
| `SDF_TESTING_MODE` | `true` for administrator-issued member sign-in codes and the isolated demo. Unset or `false` sends members a one-time password by SMS. |
| `OTP_API_URL`, `OTP_API_KEY`, `OTP_SENDER_ID`, `OTP_TEMPLATE_ID`, optional `OTP_SERVICE_NAME` and `OTP_MESSAGE_TEMPLATE` | 24x7sms gateway for member one-time passwords. `npm run sms:check` confirms them without sending. |
| `SAICONNECT_ROLES_LIVE` | `false` selects the sample assignment catalogue. |

Vite explicitly copies the database settings, session secret, admin password, system administrator phones, provider base URL and key, `SDF_TESTING_MODE` and the `OTP_*` settings from its loaded environment to the server process. Supply other mode flags in the process environment when needed locally. Changes to server environment settings require restarting the process or redeploying through the hosting environment. [Vite allowlist](../../vite.config.js) · [Server configuration](../../server/config.js)

## Verify a change

| Change area | Smallest relevant check |
| --- | --- |
| UI and packaging | `npm run build`. Check the changed flow at mobile and desktop widths and with the appropriate role. |
| Questionnaire and rules | [Question workflow tests](../../tests/question-workflow.test.js) and [question assessment tests](../../tests/question-assessment.test.js). |
| Authentication and permissions | [Access review](../../tests/access-review.test.js) and [permission tests](../../tests/permissions.test.js). |
| Snapshots and hierarchy | [Organisation source tests](../../tests/organisation-source.test.js) and [coverage tests](../../tests/organisation.test.js). |
| Submission, retry and revision behaviour | [Portal integration tests](../../tests/portal.test.js). |

Use `node --test tests/<file>.test.js` for a targeted suite or `npm test` for the whole suite. For DB-backed tests, configure `MYSQL_TEST_HOST`, `MYSQL_TEST_PORT`, `MYSQL_TEST_USER` and `MYSQL_TEST_PASSWORD` for a disposable MariaDB server. The harness creates isolated databases with generated names and drops them after use. Keep test credentials separate from the application connection. `npm run db:test:up` starts a local in-memory MariaDB container and `npm run test:docker` runs the suite against it. `npm run test:env-db` runs it against the server in `.env`, passing only the `MYSQL_*` settings, so use it only when that server is a test server. [Test harness](../../tests/mysql.js) · [Test container](../../docker-compose.test.yml) · [.env runner](../../scripts/test-env-database.js)

Vercel builds with `npm run build`, serves `dist` and hosts the API in the configured Mumbai region (`bom1`). The project’s shared testing deployment is pre-production. Confirm the hosting project and environment for any requested deployment. The build command does not install a database schema. [Hosting configuration](../../vercel.json)

## Troubleshoot by symptom

| Symptom | First check |
| --- | --- |
| “Storage is unavailable” at sign-in | Check server configuration and MariaDB connectivity from the environment making the request. Verify the session secret and required schema. The public banner alone cannot distinguish the cause. |
| Valid member sees no role | Check identifier parsing, the provider assignment’s level, locale, designation or other-role ID, active portal rules and the selected grant. For an admin, check the active profile and assigned admin roles. |
| Viewer sees fewer units than expected | Check the current jurisdiction, the cycle’s confirmed snapshot generation and selected units, and active tracker filters. Separate cycle coverage from present-day organisational assignments. |
| National viewer is slow | Read the response’s `Server-Timing` header. Compare the member lookup, hierarchy fetch and cycle summary stages where present. The cycle listing should use aggregate card queries and defer detail loading. [Timings](../../server/request-timing.js) · [Tracker queries](../../server/submission-tracker.js) |
| Submitted revision has no outcome | Check the submission window, pinned version, rule configuration, manual batch and per-question processing status. |
| Duplicate request or conflicting save | Retry the same logical operation with its original intent. On a revision conflict, reload current state before making a new edit. The framework editor reloads automatically when the response carries `stale: true`; the Translation editor reloads and keeps unsaved wording, marking phrases that changed. [Receipts](../../server/idempotency.js) |
| Hierarchy import failed | The message gives the cause and asks for a retry; nothing saved changes. Check **Recent failed capture attempts** in the snapshot register or the cycle's **Snapshot history**, then Sai Connect reachability, the hierarchy endpoint and the reported totals. A failed attempt does not block opening. [Import failure record](../../server/organisation-snapshot.js) |
