import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import { ConfirmationProvider } from './Confirmation.jsx'
import './style.css'

createRoot(document.getElementById('root')).render(
  <ConfirmationProvider>
    <App />
  </ConfirmationProvider>,
)
