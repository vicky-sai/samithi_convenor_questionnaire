import React, { useLayoutEffect, useRef } from 'react'
import { X } from 'lucide-react'

export function SidePanel({ title, onClose, action, children, dismissOnBackdrop = false, className = '' }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={className ? 'fa-dialog fa-drawer ' + className : 'fa-dialog fa-drawer'}
      aria-label={title}
      onClick={(event) => {
        if (!dismissOnBackdrop || event.target !== event.currentTarget) return
        const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect()
        if (event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom)
          onClose()
      }}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      <div className="fa-dialog-head">
        <h2>{title}</h2>
        {action}
        <button
          type="button"
          className="fa-action"
          aria-label="Close panel"
          onClick={onClose}
        >
          <X size={17} />
        </button>
      </div>
      {children}
    </dialog>
  )
}
