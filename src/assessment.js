import { questions, sections } from './data/catalog.js'

export const isFilled = (value) =>
  typeof value === 'string' && value.trim().length > 0
export const eligible = (question, answers) =>
  !question.when || question.when.values.includes(answers[question.when.id])
const pillarOrder = sections.flatMap((section) =>
  questions.filter((q) => q.section === section.id),
)
export const visibleQuestions = (answers) =>
  pillarOrder.filter((q) => eligible(q, answers))
export function progress(answers) {
  const items = visibleQuestions(answers)
  const done = items.filter((q) => isFilled(answers[q.id])).length
  return {
    done,
    total: items.length,
    percent: Math.round((done / items.length) * 100),
  }
}
export function validAnswer(question, value) {
  if (typeof value !== 'string') return false
  if (question.type === 'text')
    return value.length <= 300 && value.trim().length > 0
  return question.options.some((option) => option.id === value)
}
export function gradeAnswers(answers) {
  function score(items) {
    let earned = 0,
      possible = 0
    for (const item of items.filter((q) => q.type !== 'text')) {
      const value = item.options.find((o) => o.id === answers[item.id])
      if (!value) continue
      earned += value.score
      possible += Math.max(...item.options.map((o) => o.score))
    }
    return possible ? Math.round((100 * earned) / possible) : 0
  }
  const items = visibleQuestions(answers)
  const percent = score(items)
  return {
    version: 'demo-v1',
    percent,
    band:
      percent >= 75 ? 'Established' : percent >= 45 ? 'Developing' : 'Emerging',
    sections: Object.fromEntries(
      sections.map((s) => [
        s.id,
        score(items.filter((q) => q.section === s.id)),
      ]),
    ),
  }
}
