import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { installGlobalErrorReporter } from './lib/errorReporter'

// Capture window.onerror + unhandledrejection events and report to backend.
// Runs before chunk-reload logic below so genuine crashes get logged; chunk
// errors are filtered out inside the reporter itself.
installGlobalErrorReporter();

// Handle chunk load failures from stale cache after deploys
// When a new version is deployed, old chunk filenames no longer exist
window.addEventListener('error', (e) => {
  const msg = e.message || (e.error as Error | undefined)?.message || '';
  if (
    msg.includes('Failed to fetch dynamically imported module') ||
    msg.includes('Loading chunk') ||
    msg.includes('Loading CSS chunk')
  ) {
    // Only auto-reload once to avoid infinite loops
    const reloaded = sessionStorage.getItem('chunk_reload');
    if (!reloaded) {
      sessionStorage.setItem('chunk_reload', '1');
      window.location.reload();
    }
  }
});

// Also catch unhandled promise rejections from dynamic imports
window.addEventListener('unhandledrejection', (e) => {
  if (
    e.reason?.message?.includes('Failed to fetch dynamically imported module') ||
    e.reason?.message?.includes('Loading chunk')
  ) {
    const reloaded = sessionStorage.getItem('chunk_reload');
    if (!reloaded) {
      sessionStorage.setItem('chunk_reload', '1');
      window.location.reload();
    }
  }
});

// Clear the reload flag after successful load
sessionStorage.removeItem('chunk_reload');

// Remove server-rendered SEO content after React mounts (prevents duplicate content)
const ssrContent = document.getElementById('ssr-content');
if (ssrContent) {
  ssrContent.style.display = 'none';
  ssrContent.remove();
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
