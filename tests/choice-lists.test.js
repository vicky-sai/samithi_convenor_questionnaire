import test from 'node:test'
import assert from 'node:assert/strict'
import {
  activityTypes,
  choiceListIssue,
  choiceListsError,
  listCode,
  usesChoiceList,
  defaultChoiceLists,
  listChoices,
  suggestedListCode,
  validListCode,
} from '../src/data/choice-lists.js'

// The live shape checked in December 2026, with fewer activities.
const master = {
  success: true,
  activityMaster: [
    { activityTypeId: 1, activityTypeName: 'Spiritual Activity', activities: [
      { activityId: 10, activityName: 'Bhajan', isActive: true },
      { activityId: 11, activityName: 'Retired', isActive: false },
    ] },
    { activityTypeId: 2, activityTypeName: 'Educational Activity', activities: [
      { activityId: 20, activityName: 'Study circle', isActive: true },
    ] },
    { activityTypeId: 3, activityTypeName: 'Service Activity', activities: [
      { activityId: 30, activityName: 'Medical camp', isActive: true },
      { activityId: 31, activityName: '', isActive: true },
    ] },
    { activityTypeId: 4, activityTypeName: 'Trainings', activities: [
      { activityId: 40, activityName: 'Sevadal training', isActive: true },
      { activityId: 10, activityName: 'Bhajan', isActive: true },
    ] },
    { activityTypeId: 6, activityTypeName: 'Others', activities: [
      { activityId: 60, activityName: 'Other work', isActive: true },
    ] },
    { activityTypeName: 'No type ID', activities: [{ activityId: 90, activityName: 'Lost', isActive: true }] },
  ],
}

test('the default lists offer what the portal offered before the lists were configurable', () => {
  const choices = listChoices(activityTypes(master), defaultChoiceLists.lists)
  assert.deepEqual(choices, {
    spiritual: [{ id: '10', label: { en: 'Bhajan' } }],
    education: [{ id: '20', label: { en: 'Study circle' } }],
    service: [{ id: '30', label: { en: 'Medical camp' } }],
    others: [{ id: '60', label: { en: 'Other work' } }],
  })
  assert.equal(choiceListsError(defaultChoiceLists, defaultChoiceLists), '')
})

test('a list combines its activity types in order, each activity once', () => {
  const types = activityTypes(master)
  assert.deepEqual(types.map((t) => t.id), [1, 2, 3, 4, 6])
  const choices = listChoices(types, [
    { code: 'mixed', name: 'Mixed', types: [4, 1], active: true },
    { code: 'unknown', name: 'Unknown', types: [99], active: true },
    { code: 'off', name: 'Off', types: [1], active: false },
  ])
  assert.deepEqual(choices.mixed.map((c) => c.id), ['40', '10'])
  assert.deepEqual(choices.unknown, [])
  assert.equal(Object.hasOwn(choices, 'off'), false)
  assert.deepEqual(activityTypes({ success: true }), [])
})

test('choice lists are checked before saving', () => {
  const list = { code: 'trainings', name: 'Trainings', types: [4], active: true }
  const value = (lists, endpoint = '/api/v1/masters/activities') => ({ endpoint, lists })
  const saved = value([list])
  assert.equal(choiceListsError(value([list, { ...list, code: 'more', types: [4, 5] }]), saved), '')
  assert.match(choiceListsError(value([{ ...list, active: false }]), saved), /^$/)
  assert.match(choiceListsError(value([]), saved), /Deactivate Trainings instead of removing it/)
  assert.match(choiceListsError(value([list], 'https://elsewhere.example/x'), saved), /relative Sai Connect endpoint/)
  assert.match(choiceListsError(value([list], '//elsewhere.example/x'), saved), /relative Sai Connect endpoint/)
  assert.match(choiceListsError(value([{ ...list, code: 'Bad code' }])), /code of up to 40 lowercase/)
  assert.match(choiceListsError(value([{ ...list, code: 'constructor' }])), /code of up to 40 lowercase/)
  assert.match(choiceListsError(value([list, { ...list }])), /Two lists use the code trainings/)
  assert.match(choiceListsError(value([{ ...list, name: '  ' }])), /Name each list/)
  assert.match(choiceListsError(value([{ ...list, types: [] }])), /at least one activity type for Trainings/)
  assert.match(choiceListsError(value([{ ...list, types: [4, 4] }])), /at least one activity type/)
  assert.match(choiceListsError(value([{ ...list, types: ['4'] }])), /at least one activity type/)
  assert.match(choiceListsError(value([{ ...list, active: 'yes' }])), /Choose whether Trainings is active/)
  assert.match(choiceListsError(value([{ ...list, _new: 'x' }])), /Reload the choice lists/)
  assert.match(choiceListsError({ ...value([list]), extra: 1 }), /Reload the choice lists/)
})

test('a new list code is suggested from its name', () => {
  assert.equal(suggestedListCode('Meetings/Conferences/Events', []), 'meetings-conferences-events')
  assert.equal(suggestedListCode('Trainings', [{ code: 'trainings' }]), 'trainings-2')
  assert.equal(suggestedListCode('100 Years: Centenary', []), 'years-centenary')
  assert.equal(suggestedListCode('', []), 'list')
  assert.equal(suggestedListCode('Constructor', []), 'constructor-2')
  for (const name of ['SSS Centenary Celebrations', 'A'.repeat(80), 'Spiritual Activity'])
    assert.ok(validListCode(suggestedListCode(name, [])), name)
})

test('publishing refuses an answer whose list is missing or inactive', () => {
  const lists = [...defaultChoiceLists.lists, { code: 'events', name: 'Events', types: [5], active: false }]
  const field = (optionsSource, extra = {}) => ({ id: 'activity', label: { en: 'Activity' }, type: 'choice', optionsSource, ...extra })
  const question = (fields, extra = {}) => ({ id: 'Q1', type: 'records', fields, ...extra })
  assert.equal(listCode('activityMasters.spiritual'), 'spiritual')
  assert.equal(listCode('activityMaster'), null)
  assert.equal(listCode(undefined), null)
  assert.equal(usesChoiceList([question([field('activityMasters.spiritual')])]), true)
  assert.equal(usesChoiceList([question([{ id: 'g', type: 'group', fields: [field(undefined)] }])]), false)
  assert.equal(choiceListIssue([question([field('activityMasters.spiritual')])], lists), '')
  assert.equal(choiceListIssue([question([field('membership.total')])], lists), '')
  assert.equal(
    choiceListIssue([question([field('activityMasters.nope')])], lists, (q) => 'PR-' + q.id),
    'PR-Q1 · Activity adds choices from activityMasters.nope, which is not a Sai Connect choice list. Choose a list for this answer.',
  )
  assert.match(choiceListIssue([question([{ id: 'g', type: 'group', fields: [field('activityMasters.events')] }])], lists),
    /^Q1 · Activity adds choices from Events, which is inactive\./)
  // Inactive answers and questions are not published, so they are not checked.
  assert.equal(choiceListIssue([question([field('activityMasters.nope', { active: false })])], lists), '')
  assert.equal(choiceListIssue([question([field('activityMasters.nope')], { active: false })], lists), '')
})
