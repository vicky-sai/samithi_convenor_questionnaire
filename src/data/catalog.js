import catalog from './questionnaire.json' with { type: 'json' }

export const { languages, sections } = catalog

export const questions = catalog.questions.map(({ optionSet, ...question }) => ({
  ...question,
  options: catalog.optionSets[optionSet],
}))
