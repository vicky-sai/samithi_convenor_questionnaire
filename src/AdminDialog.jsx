import React, { useEffect, useRef } from 'react'
import { X } from 'lucide-react'

export function AdminDialog({ title, drawer, onClose, action, children }) {
  const ref = useRef(null)
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={'fa-dialog' + (drawer ? ' fa-drawer' : '')}
      aria-label={title}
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
          aria-label="Close editor"
          onClick={onClose}
        >
          <X size={17} />
        </button>
      </div>
      {children}
    </dialog>
  )
}
