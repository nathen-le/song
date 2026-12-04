import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { StoreProvider } from './state/store';
import './index.css';
import { engine } from './audio/engine';

// Test hook: ?debug exposes the playback engine for automated checks
if (new URLSearchParams(location.search).has('debug')) (window as unknown as { __engine: typeof engine }).__engine = engine;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StoreProvider>
      <App />
    </StoreProvider>
  </StrictMode>,
);
