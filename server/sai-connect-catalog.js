// Sai Connect profile schema 1.0. An array describes the fields of one row.
const counts = {
  gentsSenior: 'number',
  ladiesSenior: 'number',
  gentsYouth: 'number',
  ladiesYouth: 'number',
  total: 'number',
}
const coordinates = { latitude: 'decimal', longitude: 'decimal' }
const profile = {
  success: 'boolean',
  schemaVersion: 'text',
  generatedAt: 'datetime',
  referencePeriod: { fromDate: 'date', toDate: 'date' },
  samithiProfile: {
    samithiId: 'number',
    samithiName: 'text',
    samithiCategoryId: 'number',
    samithiCategoryName: 'text',
    districtId: 'number',
    districtName: 'text',
    stateId: 'number',
    stateName: 'text',
    establishmentYear: 'number',
    convenorSaiConnectId: 'text',
  },
  membershipProfile: {
    asOfDate: 'date',
    ...counts,
    membershipCategories: [
      { categoryId: 'number', categoryName: 'text', ...counts },
    ],
    balVikasAlumni: counts,
    balVikasGurus: counts,
    disasterManagementTrainedSelfDeclared: counts,
  },
  officeBearers: [
    {
      designationId: 'number',
      designationName: 'text',
      memberId: 'number',
      saiConnectId: 'text',
      memberName: 'text',
      gender: 'text',
      appointmentDate: 'date',
      tenureEndDate: 'date',
      isVacant: 'boolean',
      vacantSince: 'date',
    },
  ],
  sevaKendras: [
    {
      sevaKendraId: 'number',
      sevaKendraName: 'text',
      address: 'text',
      ...coordinates,
      isRegistered: 'boolean',
      ownershipType: 'text',
      isOwnedByLocalTrust: 'boolean',
    },
  ],
  adoptedPlaces: [
    {
      adoptedPlaceId: 'number',
      adoptedPlaceName: 'text',
      adoptedPlaceTypeId: 'number',
      adoptedPlaceTypeName: 'text',
      address: 'text',
      ...coordinates,
      isJointlyAdopted: 'boolean',
      jointlyAdoptedWith: [{ samithiId: 'number', samithiName: 'text' }],
    },
  ],
  activityCentres: [
    {
      activityCentreId: 'number',
      activityCentreName: 'text',
      activityCentreTypeId: 'number',
      activityCentreTypeName: 'text',
      wingId: 'number',
      wingName: 'text',
      address: 'text',
      adoptedPlaceId: 'number',
      sevaKendraId: 'number',
      ...coordinates,
    },
  ],
  activityProfile: [
    {
      wingId: 'number',
      wingName: 'text',
      activities: [
        {
          activityId: 'number',
          activityName: 'text',
          firstActivityDate: 'date',
          lastActivityDate: 'date',
          numberOfTimesReported: 'number',
          distinctMonthsReported: 'number',
          distinctWeeksReported: 'number',
          averageParticipation: Object.fromEntries(
            Object.keys(counts).map((key) => [key, 'decimal']),
          ),
          totalBeneficiaries: 'number',
          averageBeneficiaries: 'decimal',
          monthlyOccurrences: [{ month: 'text', count: 'number' }],
          occurrences: [
            {
              activityReportId: 'number',
              activityDate: 'date',
              activityCentreId: 'number',
              adoptedPlaceId: 'number',
              sevaKendraId: 'number',
              gentsSenior: 'number',
              ladiesSenior: 'number',
              gentsYouth: 'number',
              ladiesYouth: 'number',
              totalParticipants: 'number',
              beneficiaries: 'number',
            },
          ],
        },
      ],
    },
  ],
}

// Keep the versioned point IDs, translations and existing questionnaire bindings.
const aliases = new Map(
  Object.entries({
    samithi: 'samithiProfile.samithiName',
    category: 'samithiProfile.samithiCategoryName',
    district: 'samithiProfile.districtName',
    state: 'samithiProfile.stateName',
    convenorId: 'samithiProfile.convenorSaiConnectId',
    'membership.gentsSenior': 'membershipProfile.gentsSenior',
    'membership.ladiesSenior': 'membershipProfile.ladiesSenior',
    'membership.gentsYouth': 'membershipProfile.gentsYouth',
    'membership.ladiesYouth': 'membershipProfile.ladiesYouth',
    'balVikasMembers.alumni': 'membershipProfile.balVikasAlumni.total',
  }),
)

function describe(key) {
  const words = key
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/\bid\b/g, 'ID')
    .replace(/sai connect/g, 'Sai Connect')
    .replace(/bal vikas/g, 'Bal Vikas')
  return words[0].toUpperCase() + words.slice(1)
}

function profilePoints(object, prefix = '', labels = []) {
  return Object.entries(object).flatMap(([key, shape]) => {
    const path = prefix + key
    const names = [...labels, describe(key)]
    const rows = Array.isArray(shape)
    const dataType = rows
      ? 'records'
      : typeof shape === 'string'
        ? shape
        : 'group'
    const point = {
      id: path.replaceAll('[]', ''),
      path,
      dataType,
      label: { en: names.join(' · ') },
      active: true,
      schemaVersion: '1.0',
      endpoint: '/api/v1/samithis/{samithiId}/profile',
    }
    return typeof shape === 'string'
      ? [point]
      : [
          point,
          ...profilePoints(
            rows ? shape[0] : shape,
            path + (rows ? '[].' : '.'),
            names,
          ),
        ]
  })
}

export const saiConnectProfilePoints = profilePoints(profile)

export function mapProfilePoints(existing) {
  const contract = new Map(saiConnectProfilePoints.map((p) => [p.path, p]))
  const points = existing.map((point) => {
    const path = aliases.get(point.path) ?? point.path
    const definition = contract.get(path)
    if (!definition) return point
    return {
      ...point,
      path,
      schemaVersion: definition.schemaVersion,
      endpoint: definition.endpoint,
    }
  })
  const paths = new Set(points.map((p) => p.path))
  const ids = new Set(points.map((p) => p.id))
  for (const point of saiConnectProfilePoints) {
    if (paths.has(point.path)) continue
    if (ids.has(point.id))
      throw Error('Data point code already in use: ' + point.id)
    points.push(point)
  }
  return points
}
