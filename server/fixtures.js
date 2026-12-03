import { questions } from '../src/data/catalog.js'
import { gradeAnswers, eligible } from '../src/assessment.js'

export const roster = [
  [
    '9000000101',
    'Meera Rao',
    'Karnataka',
    'Bengaluru Urban',
    'Jayanagar',
    'convenor',
  ],
  [
    '9000000102',
    'Ravi Kumar',
    'Karnataka',
    'Bengaluru Urban',
    'Malleswaram',
    'convenor',
  ],
  [
    '9000000103',
    'Anita Devi',
    'Karnataka',
    'Bengaluru Urban',
    'Indiranagar',
    'convenor',
  ],
  [
    '9000000104',
    'S. Narayan',
    'Karnataka',
    'Bengaluru Urban',
    'District President',
    'dp',
  ],
]
export function fixture(phone) {
  const full = phone === '9000000103'
  const started = full || phone === '9000000102'
  const answers = {}
  if (started) {
    for (const q of questions) {
      if (!full && Object.keys(answers).length === 23) break
      if (!eligible(q, answers)) continue
      answers[q.id] =
        q.type === 'text'
          ? 'Hold a monthly volunteer meeting.'
          : q.options.at(-1).id
      if (!full && q.id === 'q22') answers[q.id] = 'no'
    }
  }
  return {
    answers,
    confirmations: started
      ? { state: true, district: true, samithi: true }
      : {},
    has_submitted: full,
    grade: full ? gradeAnswers(answers) : null,
    submitted_at: full ? new Date().toISOString() : null,
  }
}
