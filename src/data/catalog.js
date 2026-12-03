import catalog from './questionnaire.json' with { type: 'json' }

export const { languages, sections, navigation } = catalog
const topics = Object.fromEntries(
  catalog.topics.map((topic) => [topic.id, topic.label]),
)

export const questions = catalog.questions.map(
  ({ optionSet, topic, ...question }) => ({
    ...question,
    topic: topics[topic],
    options: catalog.optionSets[optionSet],
  }),
)
