# Questionnaire, evidence and assessment

## Configuring and answering a question

English is the drafting language. Use stable question, field and option identifiers for dependencies, translations and assessment mappings. **Details** controls whether an indicator is assessed, plus classification and reporting settings. **Answers** configures the input, its source, options, constraints and exceptions. The preview lets an administrator exercise the input. Enabling **Assess this indicator** makes the **Assessment** tab available. Cycle setup can refine supported settings for selected questions. [Question editor](../../src/FrameworkAdmin.jsx) · [Preview](../../src/IndicatorPreview.jsx) · [Cycle settings](../../src/CycleQuestions.jsx)

Supported inputs include single select, dropdown, multiple select, whole number, decimal, text, date, grouped fields and repeatable records. The answer renderer handles configured unknown and not-applicable choices, conditional visibility, field-level limits, card navigation and clearing responses. Linked limits can depend on other answers. The backend validates edits and submission using framework logic. Follow the value from the renderer through the save queue before changing how a card is cleared or validated. [Fields](../../src/Fields.jsx) · [Questionnaire](../../src/Assessment.jsx) · [Save queue](../../src/useAnswerQueue.js) · [Framework logic](../../src/framework.js)

## Selecting evidence

An indicator can use its own answer, linked responses or configured Sai Connect data points. For a grouped question, select the applicable subfield. Repeatable rows can supply inputs through configured record calculations. For example, where the questionnaire defines required office-bearer positions as grouped fields for a category, use those configured positions as the applicable roster. Counting only rows a respondent filled can inflate a percentage.

| Evidence setting | Meaning and availability |
| --- | --- |
| Confirmed response | The accepted value recorded for this response. Default for an evidence link. |
| Original source | The original mapped Sai Connect value. Requires a compatible active mapping. |
| Manual response | An editable response with identifiable manual input. |
| Calculated field | A configured field total. Record-level calculations have their own configuration. |

The allowed source choices depend on the selected field’s mapping, editability and calculation. When changing a field or disabling a mapping, recheck its existing evidence links. [Source compatibility](../../src/data/evidence-source.js) · [Record calculations](../../src/data/record-calculation.js)

## Configuring fulfilment

| Method | Administrator configures |
| --- | --- |
| Direct response mapping | The outcome for each usable single-choice option. A Yes/No question can map each answer directly. |
| Multiple-selection assessment | The qualifying options and a matching rule such as any, all, exact set or a count/range. |
| Value-based assessment | Typed comparisons for the chosen evidence or a configured measure. Examples include dated or numeric thresholds, a percentage with an explicit linked denominator, and numeric option values when a calculation needs them. |

The evaluator checks applicability and potential evidence conflicts before deciding fulfilment. An applicability exclusion can yield **Not applicable**. Missing evidence that prevents a decision yields **Unable to assess**. **Fulfilled** means the configured expectation is satisfied, **Partially fulfilled** means the intermediate expectation is met, and **Not fulfilled** means known evidence fails the expectation. A configured additional gate can change a fulfilled result. Administrators can set explicit failure conditions and matching behaviour. With a fallback failure rule, known evidence that meets neither full nor partial conditions can yield Not fulfilled. Invalid rule configurations have a separate processing status. No policy threshold follows from a prototype example. [Rule editor](../../src/QuestionAssessment.jsx) · [Operators, validation and evaluation](../../src/data/question-assessment.js)

## Execution and reporting

Submission freezes the revision. An administrator with publishing permission initiates Level 1 manually after the cycle closes, is archived, or has passed its submission deadline. The processor selects eligible frozen revisions against applicable versioned rules, tracks work in database rows and writes outcomes, reasons and traces. There is no cron trigger. A submitted form can therefore legitimately have no question outcome yet. [Run eligibility and result writes](../../server/question-assessment-job.js)

The administrative workbook supports one submission or scoped bulk export. It has three sheets named **Question responses**, **Pillar gradation** and **Overall gradation**. It presents recorded outcomes and explanations where authorised, and marks unavailable or restricted results. The Level 1 processor computes question outcomes. Pillar and overall rule builders remain separate future work. The presence of a workbook column or stored result type does not establish an approved grading rule. [Workbook content](../../src/submission-workbook.js) · [Export flow](../../src/submission-export.js)
