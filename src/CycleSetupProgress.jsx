import React from 'react'

const stages = ['Cycle details', 'Questions and settings', 'Unit coverage', 'Gradation']

export function CycleSetupProgress({ current, onSelect, disabled }) {
  return (
    <nav aria-label="Assessment cycle setup">
      <ol className="fa-cycle-progress">
        {stages.map((name, index) => (
          <li key={name}>
            <button type="button" aria-current={index === current ? 'step' : undefined}
              disabled={disabled} onClick={() => onSelect(index)}>
              <span aria-hidden="true">{index < current ? '✓' : index + 1}</span>{name}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  )
}
