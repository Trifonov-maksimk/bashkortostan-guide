import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { initializeTheme } from './theme'
import { TravelProvider } from './TravelActions'
import { prepareViewer } from './pocketStore'

initializeTheme()
void prepareViewer().catch(() => { /* The online guide also works without a service worker. */ })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TravelProvider><App /></TravelProvider>
  </StrictMode>,
)
