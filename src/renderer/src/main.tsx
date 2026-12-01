import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Component, StrictMode } from 'react'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import { Toaster } from 'sonner'
import { App } from './App'
import { Button } from './components/ui/button'
import './styles.css'

class WorkspaceErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children

    return (
      <main className="page">
        <h1>MoodlePilot could not load</h1>
        <p>Reload the workspace to try again.</p>
        <Button type="button" onClick={() => window.location.reload()}>
          Reload workspace
        </Button>
      </main>
    )
  }
}

const root = document.getElementById('root')
if (!root) throw new Error('Missing application root.')

const queryClient = new QueryClient()

createRoot(root).render(
  <StrictMode>
    <WorkspaceErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <HashRouter>
          <App />
          <Toaster position="bottom-right" />
        </HashRouter>
      </QueryClientProvider>
    </WorkspaceErrorBoundary>
  </StrictMode>,
)
