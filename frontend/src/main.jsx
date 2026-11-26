import { Component, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { AuthProvider } from './auth.jsx';
import { ToastProvider } from './ui.jsx';
import './styles.css';

try { document.documentElement.dataset.theme = localStorage.getItem('nx_theme') || 'dark'; } catch { document.documentElement.dataset.theme = 'dark'; }

class Boundary extends Component {
  state = { err: null };
  static getDerivedStateFromError(err) { return { err }; }
  render() {
    if (!this.state.err) return this.props.children;
    return <div style={{ padding: 40, textAlign: 'center', color: 'var(--text)' }}><h2>Something went wrong</h2><p style={{ opacity: .7 }}>{String(this.state.err.message || this.state.err)}</p><button className="btn primary" onClick={() => { window.location.href = '/'; }}>Reload app</button></div>;
  }
}

createRoot(document.getElementById('root')).render(
  <StrictMode><Boundary><BrowserRouter><ToastProvider><AuthProvider><App /></AuthProvider></ToastProvider></BrowserRouter></Boundary></StrictMode>
);
