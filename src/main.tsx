import { ErrorBoundary } from 'react-error-boundary'
import { createRoot } from 'react-dom/client'
import Crash from './components/Crash'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary FallbackComponent={Crash}>
  <App />
</ErrorBoundary>
)
