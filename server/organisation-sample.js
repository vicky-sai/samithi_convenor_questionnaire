// The seven illustrative organisations in the snapshot specification.
export const reviewConvenors = new Map([
  ['3912', '9000000101'],
  ['3913', '9000000110'],
  ['3914', '9000000103'],
])

export function sampleOrganisation() {
  const levels = ['National', 'State', 'District', 'Functional Unit']
  const example = [
    [1, 1, 'India', null],
    [2, 19, 'West Bengal', 1],
    [3, 379, 'District A', 19],
    [3, 380, 'District B', 19],
    [4, 3912, 'Samithi A', 379, 'Samithi', '1985-11-23'],
    [4, 3913, 'Bhajan Mandali B', 379, 'Bhajan Mandali', '2015-07-31'],
    [4, 3914, 'Samithi C', 380, 'Samithi'],
  ]
  return {
    success: true,
    snapshotAt: new Date().toISOString(),
    totalRecords: example.length,
    summary: {
      national: 1,
      states: 1,
      districts: 2,
      samithis: 2,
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
