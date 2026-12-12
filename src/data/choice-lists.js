// Choice lists that questions can add from the Sai Connect activity master. They are
// configured under Integration settings. Until an admin saves them, the defaults apply:
// the four activity types the portal offered before the lists were configurable.
export const choiceListSetting = 'saiConnectChoiceLists'
export const defaultChoiceLists = {
  endpoint: '/api/v1/masters/activities',
  lists: [
    { code: 'spiritual', name: 'Spiritual activities', types: [1], active: true },
    { code: 'education', name: 'Educational activities', types: [2], active: true },
    { code: 'service', name: 'Service activities', types: [3], active: true },
    { code: 'others', name: 'Other activities', types: [6], active: true },
  ],
}

// A question names a list by this source path, for example activityMasters.spiritual.
export const choiceListPath = (code) => 'activityMasters.' + code

const reservedCodes = new Set(['constructor', 'prototype'])
export const validListCode = (code) =>
  typeof code === 'string' && /^[a-z][a-z0-9-]{0,39}$/.test(code) && !reservedCodes.has(code)

export function suggestedListCode(name, lists) {
  const stem = String(name).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+|-+$/g, '').slice(0, 36).replace(/-+$/, '') || 'list'
  const used = new Set(lists.map((list) => list.code))
  let code = reservedCodes.has(stem) ? stem + '-2' : stem
  for (let n = 2; used.has(code); n++) code = stem + '-' + n
  return code
}

export function endpointError(path) {
  if (typeof path !== 'string' || !/^\/(?!\/)/.test(path) || /[\\#\s]/.test(path) || path.length > 512)
    return 'Enter a relative Sai Connect endpoint path starting with a single slash.'
  return ''
}

const listKeys = ['code', 'name', 'types', 'active']
// Saved lists cannot be removed, only deactivated, so questions keep a valid link.
export function choiceListsError(value, saved) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some((key) => !['endpoint', 'lists'].includes(key)) ||
      !Array.isArray(value.lists) || value.lists.length > 100)
    return 'Reload the choice lists and try again.'
  const endpoint = endpointError(value.endpoint)
  if (endpoint) return endpoint
  const codes = new Set()
  for (const list of value.lists) {
    if (!list || typeof list !== 'object' || Object.keys(list).some((key) => !listKeys.includes(key)))
      return 'Reload the choice lists and try again.'
    if (typeof list.name !== 'string' || !list.name.trim() || list.name.length > 120)
      return 'Name each list in up to 120 characters.'
    const name = list.name.trim()
    if (!validListCode(list.code))
      return 'Give ' + name + ' a code of up to 40 lowercase letters, numbers and hyphens, starting with a letter.'
    if (codes.has(list.code)) return 'Two lists use the code ' + list.code + '. Give each list its own code.'
    codes.add(list.code)
    if (!Array.isArray(list.types) || !list.types.length || list.types.length > 50 ||
        list.types.some((type) => !Number.isSafeInteger(type) || type < 1) ||
        new Set(list.types).size !== list.types.length)
      return 'Choose at least one activity type for ' + name + '.'
    if (typeof list.active !== 'boolean') return 'Choose whether ' + name + ' is active.'
  }
  const missing = (saved?.lists || []).find((list) => !codes.has(list.code))
  if (missing)
    return 'Deactivate ' + missing.name + ' instead of removing it, so questions that use it keep their link.'
  return ''
}

// The activity master as Sai Connect sends it: activity types, each with its activities.
export function activityTypes(master) {
  return (Array.isArray(master?.activityMaster) ? master.activityMaster : [])
    .filter((type) => type && type.activityTypeId != null &&
      Number.isSafeInteger(Number(type.activityTypeId)) && Number(type.activityTypeId) >= 1)
    .map((type) => ({
      id: Number(type.activityTypeId),
      name: String(type.activityTypeName ?? ''),
      activities: (Array.isArray(type.activities) ? type.activities : [])
        .filter((a) => a && a.activityId != null && a.activityName)
        .map((a) => ({ id: String(a.activityId), name: String(a.activityName), active: Boolean(a.isActive) })),
    }))
}

// The choices each active list adds: the active activities of its types, in order, each once.
export function listChoices(types, lists) {
  const byId = new Map(types.map((type) => [type.id, type]))
  const choices = {}
  for (const list of lists) {
    if (list.active === false || !validListCode(list.code)) continue
    const seen = new Set()
    choices[list.code] = list.types
      .flatMap((id) => byId.get(id)?.activities || [])
      .filter((a) => a.active && !seen.has(a.id) && seen.add(a.id))
      .map((a) => ({ id: a.id, label: { en: a.name } }))
  }
  return choices
}

// The list code in a source path such as activityMasters.spiritual, or null for other paths.
export const listCode = (path) =>
  typeof path === 'string' && path.startsWith('activityMasters.') ? path.slice('activityMasters.'.length) : null

// Whether a question or any of its fields adds choices from a list.
export const usesChoiceList = (items) =>
  (items || []).some((item) => listCode(item.optionsSource) != null || usesChoiceList(item.fields))

// Publishing refuses an answer that adds choices from a list that is missing or inactive.
export function choiceListIssue(questions, lists, name = (question) => question.id) {
  const byCode = new Map(lists.map((list) => [list.code, list]))
  function visit(field, question) {
    if (field.active === false) return ''
    const code = listCode(field.optionsSource)
    if (code != null) {
      const where = name(question) + (field === question ? '' : ' · ' + (field.label?.en?.trim() || field.id))
      const list = byCode.get(code)
      if (!list)
        return where + ' adds choices from ' + field.optionsSource +
          ', which is not a Sai Connect choice list. Choose a list for this answer.'
      if (!list.active)
        return where + ' adds choices from ' + list.name +
          ', which is inactive. Choose another list for this answer or activate it under Integration settings.'
    }
    for (const child of field.fields || []) {
      const issue = visit(child, question)
      if (issue) return issue
    }
    return ''
  }
  for (const question of questions) {
    const issue = visit(question, question)
    if (issue) return issue
  }
  return ''
}
