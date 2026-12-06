import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react'
import { Modal } from './components.jsx'

const ConfirmationContext = createContext(null)

export function useConfirmation() {
  return useContext(ConfirmationContext)
}

export function ConfirmationProvider({ children }) {
  const [question, setQuestion] = useState(null)
  const pending = useRef(null)
  const initialButton = useRef(null)
  const descriptionId = useId()

  const ask = useCallback((title, message, action) => {
    if (pending.current) return Promise.resolve(false)
    return new Promise((resolve) => {
      pending.current = resolve
      setQuestion({ title, message, action })
    })
  }, [])

  function answer(accepted) {
    const resolve = pending.current
    pending.current = null
    setQuestion(null)
    resolve?.(accepted)
  }
  useEffect(() => {
    function invalid(event) {
      const field = event.target
      if (!field.form || !field.validationMessage) return
      event.preventDefault()
      if (pending.current) return
      // The editor reveals hidden tabs during validation. Focus the field after dismissal.
      pending.current = () =>
        requestAnimationFrame(() => field.isConnected && field.focus())
      const label =
        field.getAttribute('aria-label') ||
        field.labels?.[0]?.firstChild?.textContent?.trim()
      setQuestion({
        title: label || 'Check this field',
        message: field.validationMessage,
      })
    }
    document.addEventListener('invalid', invalid, true)
    return () => {
      document.removeEventListener('invalid', invalid, true)
      pending.current?.(false)
      pending.current = null
    }
  }, [])

  return (
    <ConfirmationContext.Provider value={ask}>
      {children}
      {question && (
        <Modal
          title={question.title}
          role="alertdialog"
          describedBy={descriptionId}
          initialFocus={initialButton}
          onClose={() => answer(false)}
        >
          <p id={descriptionId}>{question.message}</p>
          <div className="confirmation-actions">
            {question.action ? (
              <>
                <button
                  ref={initialButton}
                  type="button"
                  className="secondary"
                  onClick={() => answer(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="primary"
                  onClick={() => answer(true)}
                >
                  {question.action}
                </button>
              </>
            ) : (
              <button
                ref={initialButton}
                type="button"
                className="primary"
                onClick={() => answer(false)}
              >
                Return to field
              </button>
            )}
          </div>
        </Modal>
      )}
    </ConfirmationContext.Provider>
  )
}
