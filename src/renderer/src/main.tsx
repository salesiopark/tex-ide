import { createRoot } from 'react-dom/client'
import './styles.css'

const isPdfWindow = new URLSearchParams(window.location.search).get('mode') === 'pdf'
const root = createRoot(document.getElementById('root')!)

if (isPdfWindow) {
  void import('./PdfWindowApp').then(({ PdfWindowApp }) => root.render(<PdfWindowApp />))
} else {
  void Promise.all([import('./editor/monaco'), import('./editor/markers'), import('./App')]).then(([, , { App }]) =>
    root.render(<App />)
  )
}
