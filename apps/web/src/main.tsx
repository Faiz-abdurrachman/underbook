import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ensureNymTunnel, installLeakGuard } from '@underbook/privacy-transport';
import './index.css';
import App from './App';

// Synchronously lock Fail-Closed Leak Guard BEFORE any component or fetch executes
installLeakGuard({ failClosed: true });

// Kick off non-blocking Nym mixnet tunnel warm-up at page boot
void ensureNymTunnel({ warmUp: true }).catch(() => {
  // Handled visibly via TunnelTelemetry banner in UI — never silent fail-open
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
