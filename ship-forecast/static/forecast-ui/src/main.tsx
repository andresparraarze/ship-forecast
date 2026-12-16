import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { view } from '@forge/bridge';
import '@fontsource-variable/big-shoulders-display';
import App from './App';
import { IssuePanel } from './IssuePanel';
import { Portfolio } from './Portfolio';
import './styles.css';

// Pull in Jira's design tokens (light/dark) so var(--ds-*) colors match the host.
void view.theme.enable();

/** One bundle, several places: the project page, the panel inside each ticket, and the portfolio page. */
function Root() {
  const [module, setModule] = useState<string | null>(null);
  useEffect(() => {
    view
      .getContext()
      .then((c) => setModule((c.extension as { type?: string } | undefined)?.type ?? 'jira:projectPage'))
      .catch(() => setModule('jira:projectPage'));
  }, []);
  if (!module) return null;
  if (module === 'jira:issuePanel') return <IssuePanel />;
  if (module === 'jira:globalPage') return <Portfolio />;
  return <App />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
