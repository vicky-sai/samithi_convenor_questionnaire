// Each entry describes a server-enforced permission. Opt in explicitly to delegated admin roles.
export const permissions = {
  frameworks: {
    adminRole: true,
    group: 'Frameworks and assessment cycles',
    label: 'Edit frameworks',
    action: 'Create, rename and discard framework drafts. Edit sections and pillars, questions, answer settings, indicator classification and whether an indicator is assessed.',
    scope: 'The shared master framework across the portal. Assessment criteria, Sai Connect data points and publishing each need their own permission.',
    localScope: 'The shared master framework. System administrators with this permission can also edit translations.',
  },
  assessment: {
    adminRole: true,
    group: 'Frameworks and assessment cycles',
    label: 'Edit assessment criteria and run assessments',
    action: 'Edit the evidence, rules, findings and notes used to assess each indicator, in framework drafts and for a cycle, and run question assessments after submissions close.',
    scope: 'Assessment criteria and question assessment runs across the portal.',
  },
  cycles: {
    adminRole: true,
    group: 'Frameworks and assessment cycles',
    label: 'Edit assessment cycles',
    action: 'Set up assessment cycles and their questions and settings, capture the organisational hierarchy, select participating units, add units to in-progress cycles and extend close dates.',
    scope: 'Assessment cycles and organisational snapshots across the portal. Opening, deactivating and reactivating a cycle require the publishing permission. Assessment criteria for a cycle need the assessment criteria permission.',
    localScope: 'Assessment cycles and organisational snapshots. System administrators with this permission can also manage the hierarchy endpoint.',
  },
  dataPoints: {
    adminRole: true,
    group: 'Frameworks and assessment cycles',
    label: 'Edit Sai Connect data points',
    action: 'Add, edit and remove the Sai Connect data points that questions and assessment criteria use.',
    scope: 'Data points in the shared master framework drafts.',
  },
  publish: {
    adminRole: true,
    group: 'Frameworks and assessment cycles',
    label: 'Publish frameworks and open cycles',
    action: 'Publish a framework version, approve reviewed translations, open cycles once coverage is confirmed, deactivate and reactivate cycles, and run question assessments after submissions close.',
    scope: 'Framework releases and assessment cycles across the portal. Changing draft content or coverage requires the editing permissions.',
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
  settings: {
    adminRole: true,
    group: 'Administration',
    label: 'Manage portal settings',
    action: 'Change portal-wide settings in the Settings tab, such as whether district, state and national viewers can open submitted answers or only see who has submitted.',
    scope: 'Portal-wide. Anyone who can manage accounts and access has this permission too.',
  },
  integrations: {
    adminRole: true,
    group: 'Administration',
    label: 'Manage Sai Connect integration settings',
    action: 'View and change the Sai Connect endpoint used to capture the organisational hierarchy.',
    scope: 'The shared hierarchy service used for future live snapshot captures across the portal.',
  },
}

// The former 'configure' permission was split. Stored grants and requests that
// still name it keep working and are read as every permission it was split into.
export const splitPermissions = {
  configure: ['frameworks', 'assessment', 'cycles', 'dataPoints'],
}
export const currentRights = (codes) =>
  Array.isArray(codes)
    ? [...new Set(codes.flatMap((code) => splitPermissions[code] || [code]))]
    : codes

export const adminPermissions = Object.fromEntries(
  Object.entries(permissions).filter(([, permission]) => permission.adminRole === true),
)
