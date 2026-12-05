import React, { useId, useState } from 'react'
import { flushSync } from 'react-dom'

export function EditorTabs({ tabs, label, readOnly = false }) {
  const id = useId()
  const [selected, setSelected] = useState(0)

  function select(index, element) {
    setSelected(index)
    element.closest('.fa-dialog-body').scrollTop = 0
  }

  function navigate(event, index) {
    const next = {
      ArrowLeft: (index + tabs.length - 1) % tabs.length,
      ArrowRight: (index + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    const button = event.currentTarget.parentElement.children[next]
    select(next, button)
    button.focus()
  }

  function revealInvalid(event) {
    const field = event.target
    const first = field.form.querySelector(
      'input:invalid, select:invalid, textarea:invalid',
    )
    if (field !== first) {
      event.preventDefault()
      return
    }
    const panel = field.closest('[role="tabpanel"]')
    const index = Number(panel.dataset.index)
    // The browser focuses the first invalid control immediately after validation.
    if (selected !== index) flushSync(() => setSelected(index))
    for (
      let node = field.parentElement;
      node && node !== panel;
      node = node.parentElement
    ) {
      if (node.tagName === 'DETAILS') node.open = true
    }
  }

  return (
    <div className="fa-editor-tabs" onInvalidCapture={revealInvalid}>
      <div className="fa-editor-tablist" role="tablist" aria-label={label}>
        {tabs.map(({ label }, index) => (
          <button
            key={label}
            type="button"
            role="tab"
            id={id + '-tab-' + index}
            aria-controls={id + '-panel-' + index}
            aria-selected={selected === index}
            tabIndex={selected === index ? 0 : -1}
            onClick={(event) => select(index, event.currentTarget)}
            onKeyDown={(event) => navigate(event, index)}
          >
            {label}
          </button>
        ))}
      </div>
      {tabs.map(({ label, content }, index) => (
        <div
          key={label}
          role="tabpanel"
          id={id + '-panel-' + index}
          aria-labelledby={id + '-tab-' + index}
          data-index={index}
          hidden={selected !== index}
        >
          {readOnly ? <fieldset disabled className="fa-unset">{content}</fieldset> : content}
        </div>
      ))}
    </div>
  )
}
