import React, { useState } from 'react'
import { createPortal } from 'react-dom'
import { FieldEditor, AnswerText } from './Fields.jsx'
import { SidePanel } from './SidePanel.jsx'
import { bindSources, materialize, sampleSource, label as title } from './framework.js'
import { evidenceInputs, frozenEvidence } from './data/question-assessment.js'

// Sample values persist while the editor stays open; evidence is derived only
// while the panel is shown, so many closed previews in a list cost nothing.
export default function IndicatorPreview({
  indicator,
  catalog,
  SampleData,
  label = 'Preview indicator evidence',
  ariaLabel,
  icon: Icon,
}) {
  const [open, setOpen] = useState(false)
  const [source, setSource] = useState(sampleSource)
  const [answers, setAnswers] = useState({})
  return (
    <>
      <button
        type="button"
        className="fa-action"
        aria-label={ariaLabel}
        onClick={() => setOpen(true)}
      >
        {Icon && <Icon size={16} aria-hidden="true" />}
        {label}
      </button>
      {open &&
        createPortal(
          <EvidencePanel
            indicator={indicator}
            catalog={catalog}
            SampleData={SampleData}
            source={source}
            setSource={setSource}
            answers={answers}
            setAnswers={setAnswers}
            onClose={() => setOpen(false)}
          />,
          document.body,
        )}
    </>
  )
}

function EvidencePanel({
  indicator,
  catalog,
  SampleData,
  source,
  setSource,
  answers,
  setAnswers,
  onClose,
}) {
  const bound = bindSources(catalog, source)
  const inputs = evidenceInputs(null, indicator, bound)
  const evidence = frozenEvidence(inputs, { source, answers, edits: answers })
  const selected = bound.questions.filter(
    (q) =>
      indicator.questions?.includes(q.id) ||
      inputs.some((i) => i.recordQuestion?.id === q.id),
  )
  return (
    <SidePanel title="Preview indicator evidence" onClose={onClose}>
      <div className="fa-dialog-body fa-stack">
        {indicator.dataPoints?.length > 0 && (
          <SampleData catalog={catalog} source={source} change={setSource} />
        )}
        {selected.map((q) => (
          <div key={q.id}>
            <strong>{title(q.label)}</strong>
            <FieldEditor
              q={q}
              source={source}
              siblings={answers}
              definitions={bound.questions}
              validate
              value={materialize(q, answers[q.id], source)}
              change={(v) => setAnswers({ ...answers, [q.id]: v })}
            />
          </div>
        ))}
        {!selected.length && !inputs.length && (
          <p>Select linked responses or data points to test their values.</p>
        )}
        {inputs.map((i) => (
          <div key={i.key}>
            <strong>{i.name}</strong>
            <div>
              <AnswerText
                q={i.field || i}
                value={evidence[i.key]}
                source={source}
              />
            </div>
          </div>
        ))}
      </div>
    </SidePanel>
  )
}
