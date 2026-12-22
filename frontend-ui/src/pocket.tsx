import { createRoot } from 'react-dom/client'
import { initializeTheme } from './theme'
import { prepareViewer } from './pocketStore'
import Pocket from './PocketPage'

initializeTheme()
void prepareViewer().catch(() => { /* An already downloaded viewer works without network access. */ })
createRoot(document.getElementById('root')!).render(<Pocket />)
