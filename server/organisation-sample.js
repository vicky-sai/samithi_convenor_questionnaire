import { publicNumbers, roster } from './fixtures.js'
// Synthetic organisations for reviewing cross-cycle submissions and access scopes.
export const reviewConvenors = new Map([
  ['3912', '9000000101'],
  ['3913', '9000000110'],
  ['3914', '9000000103'],
  ['4912', '9000000102'],
])

export function sampleOrganisation() {
  const levels = ['National', 'State', 'District', 'Functional Unit']
  const example = [
    [1, 1, 'India', null],
    [2, 19, 'West Bengal', 1],
    [3, 379, 'Kolkata', 19],
    [3, 380, 'Howrah', 19],
    [4, 3912, 'Ballygunge Samithi', 379, 'Samithi', '1985-11-23'],
    [
      4,
      3913,
      'Lake Gardens Bhajan Mandali',
      379,
      'Bhajan Mandali',
      '2015-07-31',
    ],
    [4, 3914, 'Shibpur Samithi', 380, 'Samithi'],
    [2, 29, 'Karnataka', 1],
    [3, 579, 'Bengaluru Urban', 29],
    [4, 4912, 'Malleswaram Samithi', 579, 'Samithi'],
  ]
  return {
    success: true,
    snapshotAt: new Date().toISOString(),
    totalRecords: example.length,
    summary: {
      national: 1,
      states: 2,
      districts: 3,
      samithis: 3,
      bhajanMandalis: 1,
    },
    data: example.map(
      ([level, locale, name, parent, category, established]) => ({
        AdminLevelID: level,
        AdminLevelName: levels[level - 1],
        LocaleID: locale,
        Name: name,
        ParentAdminLevelID: parent === null ? null : level - 1,
        ParentLocaleID: parent,
        ParentAdminLevelName: levels[level - 2] ?? null,
        CategoryID: category ? (category === 'Samithi' ? 1 : 2) : null,
        CategoryName: category ?? null,
        EstablishmentDate: established ?? null,
        IsActive: true,
      }),
    ),
  }
}

const reviewViewers = {
  9000000104: ['designation', 101, 3, 379],
  9000000105: ['customRole', 501, 2, 19],
  9000000106: ['designation', 301, 1, 1],
}

export function sampleMember(identifier) {
  const phone = String(identifier)
    .toUpperCase()
    .replace(/^DEMO(\d{3})$/, '9000000$1')
  if (!publicNumbers.has(phone)) return null
  const unit = [...reviewConvenors].find(([, number]) => number === phone)
  const assignment = unit
    ? ['designation', 101, 4, unit[0]]
    : reviewViewers[phone]
  if (!assignment) return null
  const [source, id, level, locale] = assignment
  const scope = { AdminLevelID: level, LocaleID: locale }
  return {
    Success: true,
    Data: {
      MemberID: Number(phone.slice(-3)),
      SaiConnectID: 'DEMO' + phone.slice(-3),
      MemberName: roster.find((r) => r.phone === phone).name,
      RegisteredMobile: phone,
      Designations:
        source === 'designation' ? [{ DesignationID: id, Scope: scope }] : [],
      CustomRoles:
        phone === '9000000102'
          ? [{ CustomRoleID: 202, Scope: { AdminLevelID: 3, LocaleID: 579 } }]
          : source === 'customRole'
            ? [{ CustomRoleID: id, Scope: scope }]
            : [],
    },
  }
}

// Example provider catalogue used only with the synthetic review organisation.
const sampleAssignments = [
  {
    AdminLevelID: 1,
    AdminLevelName: 'National',
    Designations: [{ DesignationID: 301, DesignationName: 'National officer' }],
    CustomRoles: [],
  },
  {
    AdminLevelID: 2,
    AdminLevelName: 'State',
    Designations: [],
    CustomRoles: [{ CustomRoleID: 501, CustomRoleName: 'State IT incharge' }],
  },
  {
    AdminLevelID: 3,
    AdminLevelName: 'District',
    Designations: [
      { DesignationID: 101, DesignationName: 'District President' },
      { DesignationID: 102, DesignationName: 'District Spiritual Coordinator' },
      { DesignationID: 103, DesignationName: 'District Service Coordinator' },
      { DesignationID: 104, DesignationName: 'District Education Coordinator' },
      { DesignationID: 105, DesignationName: 'District Youth Coordinator' },
    ],
    CustomRoles: [
      { CustomRoleID: 201, CustomRoleName: 'District IT Coordinator' },
      { CustomRoleID: 202, CustomRoleName: 'District Reporting Coordinator' },
      { CustomRoleID: 203, CustomRoleName: 'District SDF Coordinator' },
    ],
  },
  {
    AdminLevelID: 4,
    AdminLevelName: 'Functional Unit',
    Designations: [{ DesignationID: 101, DesignationName: 'Convenor' }],
    CustomRoles: [],
  },
]
export function sampleRoleCatalogue(level) {
  const data = sampleAssignments.find((r) => r.AdminLevelID === level)
  return {
    success: Boolean(data),
    message: 'Designations and custom roles retrieved successfully',
    data,
  }
}
