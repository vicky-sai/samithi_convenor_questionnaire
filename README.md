# Samithi Development Framework

A multilingual web form for Sri Sathya Sai Seva Organisations, India. Samithi Convenors record local activities and District Presidents (DPs) review progress across their district. [Open the live demo](https://samithiconvenorquestionnaire.vercel.app/)

## Team update · 3 December 2026

- **Name and greeting.** The app is called **Samithi Development Framework**. The welcome card greets convenors with **Sairam**.
- **Mobile-first form.** On a phone, convenors can open Profile, choose a pillar and answer one question at a time. The portal saves each answer and lets them resume where they left off.
- **Five pillars.** Profile details are verified separately. The questionnaire and district reports use the same five pillars, listed below in display order.
- **District President view.** Each Samithi has an expandable card showing its convenor, progress, submission status and demo grade. Opening the card reveals individual responses, pillar scores for submitted forms and any roster details flagged for correction.
- **Question bank.** The demo contains 50 mock questions. Once National IT shares the approved questions, we will replace the mock set.

### Development pillars

1. Functional Vibrancy
2. Member Participation and Engagement
3. Spiritual Orientation and Samithi Culture
4. Leadership and Collective Functioning
5. Youth Engagement and Sustainability

## Run locally

Use Node.js 22.13 or later. Node.js 24 is a suitable choice for both local development and Vercel.

```sh
npm ci
npm run dev
```

Open the local address printed by Vite. The same API handler runs in Vite development, Vite preview, and Vercel Functions. With the environment variables unset, local runs create a SQLite database at `.local/samithi.sqlite`. Answers survive page refreshes, sign-outs and server restarts. Local sessions using the generated signing key need a new sign-in after a server restart.

```sh
npm test
npm run build
npm run preview
```

## Demo accounts

Enter any registered sample number and use **123456** within five minutes. The **Demo guide** in the header can fill in a sample number. The numbers and profiles are fixtures. SMS is simulated.

| Mobile | Initial state | What to try |
| --- | --- | --- |
| 9000000100 | Unregistered | Check the convenor-only eligibility message |
| 9000000101 | New convenor | Verify the three details and begin a new assessment |
| 9000000102 | Half complete | Resume at the next unanswered question with 23 of 46 applicable questions saved |
| 9000000103 | Submitted | See the Sairam receipt and already-filled message |
| 9000000104 | District President | View district results, individual answers, correction flags, pillar scores and growth |

These are shared accounts. Each database seeds them once, and later sessions see the changes made by previous reviewers. A fresh demo database starts with the initial states above.

## Deploy on Vercel with free Neon Postgres

1. Put the source folder in a Git repository and import the repository into Vercel. Set the project root to the directory containing `package.json`, `api/` and `db/`. Select the **Vite** preset and Node.js **24.x**. The build command is `npm run build` and the output directory is `dist`. Import the full project so Vercel can deploy the function alongside the frontend.
2. Open the Neon integration in the Vercel Marketplace, select **Free**, create a dedicated demo database, and connect it to the project. Verify that **Production** has `SAMITHI_CONVENOR_QUESTIONNAIRE_DATABASE_URL`, the pooled connection variable created by this project’s integration. The server reads it directly. An explicit `DATABASE_URL` takes precedence, and `POSTGRES_URL` is also supported. [Neon on Vercel](https://vercel.com/marketplace/neon)
3. Generate a session signing key on your own machine and save its value as `SESSION_SECRET` in the project's environment settings. Both the connection string and the signing key belong in server environment variables. A `VITE_` prefix would expose them to the browser.

   ```sh
   openssl rand -hex 32
   ```

4. Deploy or redeploy after setting both variables. The first registered demo sign-in creates the three tables and seeds the fixtures. Use a database role with permission to create tables and read and write rows in the demo schema. No manual SQL import is required. For preview deployments, set the same variable names in **Preview** and connect a separate demo database or Neon branch if independent sample data is desired.
5. Open the deployed URL with the in-progress account. Answer a question, wait for **Progress saved**, sign out, and sign in again. The DP account can inspect the updated progress. The submitted account demonstrates a completed result without filling all 50 questions.

Neon currently offers a $0 plan with 1 GB of database storage and 100 CU-hours per month per project. Vercel Hobby is free for qualifying personal, non-commercial use. Confirm hosting eligibility with Vercel for an organisation-owned rollout. [Neon pricing](https://neon.com/pricing) · [Vercel Hobby](https://vercel.com/docs/plans/hobby)

**What National IT needs to supply for the hosted demo:** a Vercel project connected to the source repository, its linked Neon Free database, the two server-side environment variables, and confirmation of the intended use of the official centenary artwork. Keep secret values inside Vercel.

## How responses persist

The server authenticates the registered demo mobile number and OTP challenge, then sets a signed eight-hour HTTP-only session cookie. Each answer is written to the database through `POST /api/portal`. The server derives the account and district from that session. Each State, District and Samithi verification is saved separately. A **No** flags the roster detail for DP follow-up and allows the convenor to continue.

| Table | Purpose |
| --- | --- |
| `convenors` | Demo roster, Samithi assignment, State, District and role |
| `assessments` | One assessment per convenor for this demo cycle, with JSONB answers and confirmations, rubric/catalog version, revision, grade, `has_submitted` and timestamps |
| `prior_assessments` | Historical score and rubric version used to compute the change from an earlier assessment |

Selections are stored as stable question and option IDs, for example `{"q01":"two_three"}`. The one short-text question stores the convenor's own text. Each selection saves immediately. Short text saves after a brief typing pause. The UI waits for confirmation before moving forward. Revision checks catch competing edits. Changing a parent answer removes hidden follow-up answers. Returning convenors resume at the first unanswered applicable question.

Submission checks every applicable response on the server, calculates the grade and writes the result and `has_submitted = true` in one update. Further edits are locked. Repeating a successful submission returns the existing receipt.

## Questionnaire and demo grading

The JSON catalog in `src/data/questionnaire.json` contains 50 questions across five development pillars. Six questions are conditional, so a convenor sees 44–50 questions. All question and option labels are available in English and the 22 Scheduled Indian languages. The progress percentage uses the current count of applicable questions. A newly revealed follow-up can change the denominator. Each completed pillar earns a checkmark.

The catalog holds stable IDs, locale maps, option sets, question types, branch rules and option scores. `src/copy.js` holds translated text for the main convenor controls. The demo guide, some supporting UI text, service errors and DP reporting use English. Native-speaker review is needed before official use. Support for any additional regional languages requires their locale labels.

The **illustrative rubric** divides awarded points by the maximum possible points for applicable scored questions, rounds to the nearest percentage, and applies these bands. The short-text question is excluded from scoring.

| Score | Demo grade |
| --- | --- |
| 75–100% | Established |
| 45–74% | Developing |
| 0–44% | Emerging |

The DP can inspect each pillar's score. Growth uses the change in percentage points from a previous result under the same rubric. The submitted sample has an earlier score of 72% and a current score of 100%. A first submission establishes a baseline.

## Inputs for an official rollout

National IT would supply the approved question bank and translations, branching rules, grade thresholds and weights, assessment cycle dates, authorised roster and DP assignments, and SMS provider details for real OTP delivery. Replace the public demo accounts and static OTP flow before collecting actual responses.

The greeting uses the official centenary emblem and a photograph of Swami with his hand raised in blessing. The Sri Sathya Sai Media Centre requests prior written consent from the Central Trust for use of the emblem. Confirm the organisation's permission before sharing. Both images and the fonts are served locally. The **Sound** control plays an original, optional bell and drone phrase using Web Audio. [Artwork sources and usage notice](public/media/SOURCES.md)
