import { Component } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

// If a change breaks the app, show what went wrong instead of a blank window. The reload
// watcher in index.html keeps running, so the next good build brings the page back.
class Crash extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="crash">
        <h2>The app hit an error</h2>
        <pre>{String(error.stack || error.message)}</pre>
        <p>It reloads by itself when the code changes.</p>
      </div>
    );
  }
}

createRoot(document.getElementById('root')!).render(<Crash><App /></Crash>);
