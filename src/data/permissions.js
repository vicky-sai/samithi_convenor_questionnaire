// Each entry describes a server-enforced permission. Opt in explicitly to delegated admin roles.
export const permissions = {
  configure: {
    adminRole: true,
    group: 'Frameworks and assessment cycles',
    label: 'Edit framework and assessment cycles',
    action: 'Create and edit framework drafts, questions, answer settings and question assessment rules. Set up cycles, capture the organisational hierarchy and select participating units.',
    scope: 'Shared framework and cycle configuration across the portal. Publishing a version and opening a cycle require the publishing permission.',
    localScope: 'Shared framework and cycle configuration. System administrators with this permission can also edit translations and manage the hierarchy endpoint.',
  },
  publish: {
    adminRole: true,
    group: 'Frameworks and assessment cycles',
    label: 'Publish frameworks and open cycles',
    action: 'Publish a framework version, approve reviewed translations, open cycles once coverage is confirmed and run question assessments after submissions close.',
    scope: 'Framework releases and assessment cycles across the portal. Changing draft content or coverage requires the editing permission.',
  },
  translate: {
    adminRole: true,
    group: 'Frameworks and assessment cycles',
    label: 'Edit translations',
    action: 'Enter regional wording for questionnaire content and mark a translation as reviewed. Final approval requires publishing permission.',
    scope: 'Working framework drafts in the regional languages assigned to this person in their admin profile.',
    localScope: 'Working framework drafts in the languages assigned to this translator.',
  },
  reopen: {
    adminRole: true,
    group: 'Submissions and reporting',
    label: 'Review and reopen submissions',
    action: 'Review submission status and reopen one or more submitted assessments together with a recorded reason so the convenor can make corrections.',
    scope: 'Units covered by the cycle and by the person’s current Sai Connect viewer assignments. A matching active viewer access rule is required.',
    localScope: 'Submitted assessments available to this portal account for the selected cycle.',
  },
  dashboard: {
    group: 'Submissions and reporting',
    label: 'View dashboards',
    action: 'See completion figures, submission status and progress for participating units.',
    scope: 'Units within the account’s jurisdiction for the selected assessment cycle.',
  },
  responses: {
    group: 'Submissions and reporting',
    label: 'View responses',
    action: 'Browse the submission tracker and read the answers in submitted questionnaire revisions.',
    scope: 'Covered units within the account’s jurisdiction.',
  },
  export: {
    group: 'Submissions and reporting',
    label: 'Export records',
    action: 'Export assessment records for the selected cycle. With response access, the person can also print or download a submitted revision.',
    scope: 'Records for units within the account’s jurisdiction.',
  },
  exportSubmissions: {
    adminRole: true,
    group: 'Submissions and reporting',
    label: 'Download submission workbooks',
    action: 'Download one submitted revision or a workbook of all submitted units in a cycle, including recorded question outcomes, pillar grades and overall grades with explanations.',
    scope: 'Covered units within the administrator’s active Sai Connect submission-viewing jurisdiction.',
  },
  audit: {
    adminRole: true,
    group: 'Administration',
    label: 'View change history',
    action: 'Read recorded changes to frameworks, accounts, cycles and accessible submissions, including who made each change and when.',
    scope: 'Portal configuration history and assessment events available for the selected cycle.',
  },
  users: {
    adminRole: true,
    group: 'Administration',
    label: 'Manage accounts and access',
    action: 'Create and edit local accounts, Sai Connect access rules, admin roles and admin profiles. Assign roles, activate or deactivate access and issue temporary member sign-in codes.',
    scope: 'Portal-wide. This person can grant administrative permissions to others. Editing a shared role changes access for every profile assigned to it.',
  },
  integrations: {
    adminRole: true,
    group: 'Administration',
    label: 'Manage Sai Connect integration settings',
    action: 'View and change the Sai Connect endpoint used to capture the organisational hierarchy.',
    scope: 'The shared hierarchy service used for future live snapshot captures across the portal.',
  },
}

export const adminPermissions = Object.fromEntries(
  Object.entries(permissions).filter(([, permission]) => permission.adminRole === true),
)
