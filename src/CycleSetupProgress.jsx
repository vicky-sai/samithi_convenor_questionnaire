import React from 'react'

const stages = [
  'Cycle details',
  'Questions and settings',
  'Organisational snapshot',
  'Unit coverage',
]
export function CycleSetupProgress({ current, completedThrough = current - 1, complete = false }) {
  return (
    <ol
      className="fa-cycle-progress"
      aria-label="Assessment cycle setup progress"
    >
      {stages.map((name, index) => (
        <li
          key={name}
          aria-current={index === current && !complete ? 'step' : undefined}
        >
          <span>{index <= completedThrough || complete ? '✓' : index + 1}</span> {name}
        </li>
      ))}
    </ol>
  )
}
