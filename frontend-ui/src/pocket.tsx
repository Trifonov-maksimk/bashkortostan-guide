import { createRoot } from 'react-dom/client'
import { initializeTheme } from './theme'
import { prepareViewer } from './pocketStore'
import Pocket from './PocketPage'

const key = new URLSearchParams(location.search).get('run')

initializeTheme()
void prepareViewer().catch(() => { /* An already downloaded viewer works without network access. */ })
const root = createRoot(document.getElementById('root')!)
if (key && location.pathname === '/pocket.html') {
  root.render(<main>Открываем поездку…</main>)
  void import('./RoadPage').then(({default: Road}) => root.render(<Road runKey={key}/>))
    .catch(() => root.render(<main>Поездку не удалось открыть. <a href="/pocket.html">Загрузки ↗</a></main>))
} else root.render(<Pocket />)
