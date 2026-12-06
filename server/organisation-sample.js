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
    [4, 3913, 'Lake Gardens Bhajan Mandali', 379, 'Bhajan Mandali', '2015-07-31'],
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
