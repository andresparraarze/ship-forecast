import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { view } from '@forge/bridge';
import '@fontsource-variable/big-shoulders-display';
import App from './App';
import './styles.css';

// Pull in Jira's design tokens (light/dark) so var(--ds-*) colors match the host.
void view.theme.enable();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
