import { Component, StrictMode, type ErrorInfo, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerBible } from '../../shared/bible'
import kjv from '../../shared/data/kjv.json'
import neno from '../../shared/data/neno.json'
import web from '../../shared/data/web.json'
import { App } from './App'
import { registerOnlineBibles } from './onlineBible'
import './styles.css'

// These Bibles are public domain or openly licensed, so they ship inside the app and work offline.
registerBible(kjv)
registerBible(web)
registerBible(neno)
// NIV and NKJV are licensed: their chapters are fetched on demand and then saved on this computer.
registerOnlineBibles(Object.fromEntries(Object.entries(kjv.books).map(([book, chapters]) => [book, (chapters as unknown[]).length])))

/** A crash while drawing must never leave a blank window: show what went wrong and a way out. */
class Safety extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Song and Scripture crashed:', error, info.componentStack)
  }

  render(): ReactNode {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <div style={{ padding: 32, maxWidth: 760, margin: '0 auto', color: '#eee', font: '15px/1.5 Segoe UI, system-ui, sans-serif' }}>
        <h2>Something went wrong</h2>
        <p>The app hit an error while starting. Please send this message to the developer:</p>
        <pre style={{ whiteSpace: 'pre-wrap', background: '#161616', border: '1px solid #333', borderRadius: 8, padding: 12 }}>
          {error.name}: {error.message}
          {'\n\n'}
          {(error.stack ?? '').split('\n').slice(1, 6).join('\n')}
        </pre>
        <p>If the message mentions saved data, clearing the saved data usually fixes it. This removes your saved service plan, themes and songs on this computer.</p>
        <button
          style={{ padding: '8px 14px', borderRadius: 6, border: '1px solid #555', background: '#222', color: '#eee', cursor: 'pointer' }}
          onClick={() => {
            if (window.confirm('Clear all saved songs, program entries, plan and themes on this computer?')) {
              localStorage.clear()
              location.reload()
            }
          }}
        >
          Clear saved data and restart
        </button>
      </div>
    )
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Safety>
      <App />
    </Safety>
  </StrictMode>
)
