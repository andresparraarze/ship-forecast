import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { view } from '@forge/bridge';
import '@fontsource-variable/big-shoulders-display';
import App from './App';
import { CardHost, isCardSetting } from './Card';
import { CardConfig } from './CardConfig';
import { IssuePanel } from './IssuePanel';
import { Portfolio } from './Portfolio';
import './styles.css';

// Pull in Jira's design tokens (light/dark) so var(--ds-*) colors match the host.
void view.theme.enable();

/** This app's id (manifest app.id), for links to its project page from places whose localId doesn't carry it. */
const APP_ID = 'f9c99c3f-2b4f-4b2f-8685-6a1cf4e97d09';

interface Ctx {
  localId?: string;
  environmentId?: string;
  siteUrl?: string;
  extension?: {
    type?: string;
    entryPoint?: string;
    gadgetConfiguration?: unknown;
    config?: unknown;
    macro?: { isConfiguring?: boolean };
  };
}

/** One bundle, several places: the project page, the ticket panel, the portfolio page, the dashboard gadget and the Confluence macro. */
function Root() {
  const [ctx, setCtx] = useState<Ctx | null>(null);
  useEffect(() => {
    view
      .getContext()
      .then((c) => setCtx(c as Ctx))
      .catch(() => setCtx({}));
  }, []);
  if (!ctx) return null;
  const ext = ctx.extension ?? {};
  const m = /extension\/([0-9a-z-]+)\/([0-9a-z-]+)\//i.exec(ctx.localId ?? '');
  const appPath = m ? `apps/${m[1]}/${m[2]}` : ctx.environmentId ? `apps/${APP_ID}/${ctx.environmentId}` : null;
  // Cards navigate with a full URL so the link works from Confluence too.
  const appUrl = appPath ? `${(ctx.siteUrl ?? '').replace(/\/$/, '')}/jira/software/projects/{KEY}/${appPath}` : null;

  switch (ext.type) {
    case 'jira:issuePanel':
      return <IssuePanel />;
    case 'jira:globalPage':
      return <Portfolio />;
    case 'jira:dashboardGadget': {
      const saved = isCardSetting(ext.gadgetConfiguration) ? ext.gadgetConfiguration : null;
      if (ext.entryPoint === 'edit') return <CardConfig initial={saved} onSave={(s) => view.submit(s)} />;
      return <CardHost setting={saved} appUrl={appUrl} where="gadget" />;
    }
    case 'macro': {
      const saved = isCardSetting(ext.config) ? ext.config : null;
      if (ext.macro?.isConfiguring) return <CardConfig initial={saved} onSave={(s) => view.submit({ config: s })} />;
      return <CardHost setting={saved} appUrl={appUrl} where="macro" />;
    }
    default:
      return <App />;
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
