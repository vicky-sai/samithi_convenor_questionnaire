# Samithi Development Framework portal

**Handover baseline** · 9 December 2026 · Git revision `0bfd38a`. This guide describes the checked-out source. Deployed settings, installed database objects and provider availability were outside this review. The `feature/handover-fixes` branch adds the stale-conflict reload described in [API and access](api-and-access.md).

The portal helps Samithis and Bhajan Mandalis reflect on their development. Administrators publish a versioned questionnaire and define cycle coverage. Convenors confirm their unit profile and submit responses for the reporting period. Office bearers track covered units within their jurisdiction. After submissions close, an authorised administrator can run question-level assessment. Completion percentage measures submission progress. Fulfilment describes the evidence for an individual indicator.

## Read in order

| Guide | What it answers |
| --- | --- |
| [Portal workflows](portal-workflows.md) | Who uses each workspace? How do a framework, a cycle and a submission move through the portal? |
| [API and access](api-and-access.md) | Which API does the browser call? How do member validation, role selection, jurisdiction and Sai Connect requests work? |
| [MariaDB](mariadb.md) | Which records define coverage, preserve submitted answers and make retries safe? |
| [Questionnaire and assessment](questionnaire-and-assessment.md) | How do configured inputs become verified answers, question outcomes and exportable results? |
| [Development and operations](operations.md) | How do I run the project, choose relevant tests and investigate a failure? |

## Where a request goes

The React application calls the portal through a common browser client. Vite forwards the local request to the same Node handler that Vercel exposes. The handler resolves the session and delegates either to the local/admin workspace or the Sai Connect workspace. Server modules enforce grants, call Sai Connect where necessary and persist business records in MariaDB. Start with the [React entry](../../src/App.jsx), [browser client](../../src/api.js), [Vite configuration](../../vite.config.js), [Vercel API entry](../../api/portal.js) and [portal handler](../../server/portal.js).

For a discrepancy, follow the UI action through the dispatcher to its query, then check the tests for that path.

## Before changing code

Read the [mandatory agent instructions](../AGENTS.md) and the [scope decisions](../docs/08-decisions.md) first. The guides in this folder describe the current source and take precedence over the older material.

| Older material | What it preserves |
| --- | --- |
| [Functional and delivery notes](../docs/01-functional.md) | Functional intent, lifecycle, rules, translation, integration and acceptance requirements |
| [Relational database V2](../SDF_Relational_Database_V2/README.md) | A proposed schema that the portal did not adopt, and the original V1.3 records in its SQL seed |

Treat prototype thresholds as examples. Approved assessment policy belongs in versioned configuration. The gradation HTML prototypes, the developer specification HTML and the Questionnaire V1.3 DOCX are referenced by the older notes but are not part of this handover copy.
