import React, { useId, useState } from 'react'
import { flushSync } from 'react-dom'

export function EditorTabs({ tabs, label, readOnly = false, onSelect }) {
  const id = useId()
  const [selected, setSelected] = useState(0)

  function select(index) {
    flushSync(() => { setSelected(index); onSelect?.(index) })
    document.getElementById(id + '-panel-' + index).scrollTop = 0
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
    let target = next
    const direction = ['ArrowLeft', 'End'].includes(event.key) ? -1 : 1
    while (tabs[target].disabled) target = (target + direction + tabs.length) % tabs.length
    select(target)
    event.currentTarget.parentElement.children[target].focus()
  }

  function revealInvalid(event) {
    const field = event.target
    if (!field.form) return
    const first = field.form.querySelector(
      'input:invalid, select:invalid, textarea:invalid',
    )
    if (field !== first) {
      event.preventDefault()
      return
    }
    const panel = field.closest('[role="tabpanel"]')
    if (!panel) return
    const index = Number(panel.dataset.index)
    // The browser focuses the first invalid control immediately after validation.
    if (selected !== index) flushSync(() => { setSelected(index); onSelect?.(index) })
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
        {tabs.map(({ label, disabled }, index) => (
          <button
            key={label}
            type="button"
            role="tab"
            disabled={disabled}
            id={id + '-tab-' + index}
            aria-controls={id + '-panel-' + index}
            aria-selected={selected === index}
            tabIndex={selected === index ? 0 : -1}
            onClick={() => select(index)}
            onKeyDown={(event) => navigate(event, index)}
          >
            {label}
          </button>
        ))}
      </div>
      {tabs.map(({ label, content, disabled }, index) => (
        <div
          key={label}
          role="tabpanel"
          id={id + '-panel-' + index}
          aria-labelledby={id + '-tab-' + index}
          data-index={index}
          hidden={selected !== index}
        >
          {disabled ? null : readOnly ? <fieldset disabled className="fa-unset">{content}</fieldset> : content}
        </div>
      ))}
    </div>
  )
}
