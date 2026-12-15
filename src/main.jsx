import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import ConvenorPreviewDevice from './ConvenorPreviewDevice.jsx'
import { ConfirmationProvider } from './Confirmation.jsx'
import './style.css'

// The framework preview's phone loads this page with ?convenor-preview.
const convenorPreview = new URLSearchParams(window.location.search).has('convenor-preview')

createRoot(document.getElementById('root')).render(
  <ConfirmationProvider>
    {convenorPreview ? <ConvenorPreviewDevice /> : <App />}
  </ConfirmationProvider>,
)
