import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { view } from '@forge/bridge';
import '@fontsource-variable/big-shoulders-display';
import App from './App';
import { IssuePanel } from './IssuePanel';
import './styles.css';

// Pull in Jira's design tokens (light/dark) so var(--ds-*) colors match the host.
void view.theme.enable();

/** One bundle, two places: the project page and the panel inside each ticket. */
function Root() {
  const [module, setModule] = useState<string | null>(null);
  useEffect(() => {
    view
      .getContext()
      .then((c) => setModule((c.extension as { type?: string } | undefined)?.type ?? 'jira:projectPage'))
      .catch(() => setModule('jira:projectPage'));
  }, []);
  if (!module) return null;
  return module === 'jira:issuePanel' ? <IssuePanel /> : <App />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
