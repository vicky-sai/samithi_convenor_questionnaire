export const categoryName = (value) =>
  ({
    samithi: 'Samithi',
    'bhajan-mandali': 'Bhajan Mandali',
    district: 'District',
    state: 'State',
    national: 'National',
  })[value] || value
// Row labels in progress tables.
export const categoryPlural = (value) =>
  ({
    samithi: 'Samithis',
    'bhajan-mandali': 'Bhajan Mandalis',
    district: 'Districts',
    state: 'States',
    national: 'National',
  })[value] || value
