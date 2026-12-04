import React from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

type DiagnosticState = { message: string };

class AppErrorBoundary extends React.Component<React.PropsWithChildren, DiagnosticState> {
  state: DiagnosticState = { message: '' };

  static getDerivedStateFromError(error: unknown): DiagnosticState {
    return {
      message: error instanceof Error ? error.message : String(error || 'Error desconocido al iniciar la aplicación'),
    };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    console.error('LogBook eQSL Express: error de renderizado', error, info.componentStack);
  }

  render() {
    if (this.state.message) return <DiagnosticScreen message={this.state.message} />;
    return this.props.children;
  }
}

function DiagnosticScreen({ message }: { message: string }) {
  return (
    <main style={{ minHeight: '100vh', padding: '28px 18px', background: '#0f172a', color: '#f8fafc', fontFamily: 'system-ui, sans-serif' }}>
      <section style={{ maxWidth: 680, margin: '8vh auto', padding: 24, border: '1px solid #475569', borderRadius: 16, background: '#1e293b' }}>
        <h1 style={{ fontSize: 24, fontWeight: 800, marginBottom: 12 }}>LogBook eQSL Express</h1>
        <p style={{ marginBottom: 16 }}>La aplicación encontró un error al iniciarse. Tus contactos guardados no se han borrado.</p>
        <p style={{ fontSize: 14, color: '#cbd5e1', marginBottom: 8 }}>Detalle técnico para diagnosticar:</p>
        <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', padding: 12, borderRadius: 8, background: '#020617', color: '#fca5a5', fontSize: 13 }}>{message}</pre>
        <button type="button" onClick={() => window.location.reload()} style={{ marginTop: 18, padding: '10px 16px', borderRadius: 8, background: '#38bdf8', color: '#082f49', fontWeight: 700 }}>Volver a intentar</button>
      </section>
    </main>
  );
}

// Vite emits this event when a lazy-loaded chunk belongs to an older build.
// Reload once so an open tab switches to the current HTML and asset manifest.
const CHUNK_RECOVERY_KEY = 'logbook_chunk_recovery';
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  try {
    if (sessionStorage.getItem(CHUNK_RECOVERY_KEY) === '1') {
      console.error('LogBook: el módulo sigue sin estar disponible después de actualizar la página.');
      return;
    }
    sessionStorage.setItem(CHUNK_RECOVERY_KEY, '1');
  } catch (error) {
    console.warn('LogBook: no se pudo guardar la protección de reintento del módulo.', error);
  }
  window.location.reload();
});
window.addEventListener('load', () => {
  window.setTimeout(() => {
    try { sessionStorage.removeItem(CHUNK_RECOVERY_KEY); } catch { /* El almacenamiento de sesión puede estar bloqueado. */ }
  }, 20000);
}, { once: true });

// Keep every Vercel URL for this app on the single production origin.
// Browser storage (identity, profile and PWA state) is isolated per origin;
// opening a deployment-specific URL would otherwise look like a new device.
const CANONICAL_PRODUCTION_ORIGIN = 'https://logbook-eqsl-express-lu-1-tsb.vercel.app';
if (
  window.location.hostname.endsWith('.vercel.app') &&
  window.location.origin !== CANONICAL_PRODUCTION_ORIGIN
) {
  window.location.replace(
    CANONICAL_PRODUCTION_ORIGIN + window.location.pathname + window.location.search + window.location.hash
  );
}

const rootElement = document.getElementById('root');
if (rootElement) {
  createRoot(rootElement).render(
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  );
} else {
  document.body.innerHTML = '<main style="padding:24px;font-family:system-ui"><h1>LogBook eQSL Express</h1><p>No se encontró el elemento raíz de la aplicación.</p></main>';
}

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
      .then((registration) => {
        const checkForUpdate = () => {
          if (document.visibilityState !== 'visible') return;
          registration.update().catch((error) => {
            console.warn('No se pudo comprobar silenciosamente si hay una nueva versión:', error);
          });
        };

        // Check immediately, then periodically while the app remains open.
        checkForUpdate();
        window.setInterval(checkForUpdate, 5 * 60 * 1000);

        // Also check when the user returns to the app or connectivity returns.
        document.addEventListener('visibilitychange', checkForUpdate);
        window.addEventListener('online', checkForUpdate);
      })
      .catch((error) => {
        console.warn('No se pudo registrar el sistema de actualización:', error);
      });
  });
}
