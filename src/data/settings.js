import { languages } from './catalog.js'

// Portal-wide settings edited in the Settings tab. A setting that has not been
// saved uses its default, so a new setting changes nothing until an admin does.
export const regionalLanguages = languages.filter(({ id }) => id !== 'en')
export const responseLevels = ['district', 'state', 'national']
export const responseLevelNames = { district: 'District', state: 'State', national: 'National' }

export const settingDefaults = {
  // Whether Sai Connect viewers granted at each level can open submitted answers.
  // With a level off, its viewers still see which units have submitted.
  responseVisibility: { district: true, state: true, national: true },
  // Whether those viewers can also print or download the answers they can open.
  responseExport: { district: true, state: true, national: true },
  // Whether those viewers also see the pillar and overall grades and their findings with
  // the answers they can open. Off by default, so grades stay with administrators.
  gradeVisibility: { district: false, state: false, national: false },
  // Whether a submitted questionnaire reopens by itself when a question newly
  // switched on in its cycle applies to it. Off: it stays submitted until reopened.
  reopenOnNewQuestions: { automatic: true },
  // Whether convenors see their unit's answers from its previous cycle, read-only.
  previousCycleAnswers: { convenors: false },
  // The regional languages convenors and office bearers can choose; English always is.
  // A language switched off stays open to translators and is not required to publish.
  respondentLanguages: Object.fromEntries(regionalLanguages.map(({ id }) => [id, true])),
}

const settingMessages = {
  responseVisibility: 'Choose whether each level can view answers.',
  responseExport: 'Choose whether each level can download answers.',
  gradeVisibility: 'Choose whether each level can see grades.',
  reopenOnNewQuestions: 'Choose whether questionnaires reopen automatically.',
  previousCycleAnswers: 'Choose whether convenors see previous answers.',
  respondentLanguages: 'Choose the languages available to respondents.',
}

export function settingError(key, value) {
  if (!Object.hasOwn(settingDefaults, key)) return 'Choose a listed setting.'
  const expected = Object.keys(settingDefaults[key])
  const keys = value && typeof value === 'object' && !Array.isArray(value) ? Object.keys(value) : null
  if (!keys || keys.length !== expected.length || expected.some((k) => typeof value[k] !== 'boolean'))
    return settingMessages[key]
  return ''
}

// English, then the regional languages switched on.
export const availableLanguages = (settings) =>
  ['en', ...regionalLanguages.filter(({ id }) => settings.respondentLanguages[id]).map(({ id }) => id)]

// A cycle can set its own list of languages, which replaces the portal-wide list for its
// convenors and office bearers. null, the default, keeps the portal-wide list.
export const cycleLanguagesError = (value) =>
  value === null || settingError('respondentLanguages', value) === ''
    ? ''
    : 'Choose the languages available in this cycle.'
// The languages a cycle's respondents can choose: the cycle's own list, else the portal's.
export const cycleLanguageIds = (own, portal) =>
  own ? availableLanguages({ respondentLanguages: own }) : portal

// One sentence per language with gaps, e.g. "Nepali: in Samithi version 3, 2 phrases have
// no translation."
export function gapSentences(gaps) {
  const count = (n, one, many) => n + ' ' + (n === 1 ? one : many)
  return regionalLanguages
    .filter(({ id }) => gaps[id]?.length)
    .map(({ id, english }) => english + ': ' + gaps[id].map((g) => {
      const parts = [
        g.missing && count(g.missing, 'phrase has no translation', 'phrases have no translation'),
        g.unapproved && count(g.unapproved, 'translation waits for approval', 'translations wait for approval'),
      ].filter(Boolean).join(' and ')
      return (g.draft ? 'in the ' + g.framework + ' draft, ' : 'in ' + g.framework + ' version ' + g.version + ', ') + parts
    }).join('; ') + '.')
}
