# Ship Forecast: notes for AI agents

The product spec is `../ship-forecast-spec.md`. Read it first and ask before changing scope.
Codegeist 2026 deadline: **Tue Dec 22, 2026, 12:00 PM Pacific**.

## Stack decisions (made; don't revisit)
- **Custom UI** (not UI Kit): React 19 + TypeScript + Vite in `static/forecast-ui`, built to `static/forecast-ui/dist`.
- Backend: TypeScript Forge functions in `src/` (the Forge CLI bundles them with ts-loader; keep `noEmit` out of `tsconfig.json`).
- `src/engine/` is pure TypeScript with **no Forge imports**. It is shared by the resolvers/actions and the browser (via the `@engine` Vite alias), so what-ifs run instantly client-side.
- `src/jira/parse.ts` holds the pure JSON-flattening helpers (unit-tested); `src/jira/client.ts` does the REST calls.
- No Forge LLM (it is billed). AI surfaces are Rovo (`rovo:agent`, actions) and `rovo:mcp`.
- No hardcoded demo values in the engine or shipped logic. Demo data comes from `seed/` via CSV import.

## Rules
- UI resolvers read Jira **asUser** (people only see what they can see). Rovo/MCP actions also use **asUser**; only when that fails (external MCP clients without user consent) they fall back to **asApp**, after a `/permissions/check` for the asking account (BROWSE_PROJECTS to read, EDIT_ISSUES to move tickets).
- `move_tickets_to_release` is the only action that writes to Jira (fix versions only, at most 10 tickets, after the person confirms).
- Use `/rest/api/3/search/jql` (the old `/search` is retired) and `/search/approximate-count` for counts.
- Keep scopes minimal: currently `read:jira-work`, `read:jira-user`, `write:jira-work` (for moving tickets between releases). Adding a scope means redeploy **and** `forge install --upgrade`.
- Tests: Vitest with fixed seeds (`npm test`). Write the failing test first.

## Commands (run from this directory)
- `npm test` · `npm run typecheck` · `forge lint`
- `npm run deploy` (builds the UI, then `forge deploy --non-interactive -e development`)
- `forge install --non-interactive --upgrade --demo-site --product jira -e development` (after scope changes)
- `forge logs -e development --since 15m`
- Dev site: https://one-atlas-iykp.atlassian.net (expires 2027-03-15). The app's page is under a project's **More → Ship Forecast**.

## Browser steps
Flag anything that needs a browser. The user can hand it to another agent (Muse), or Claude can do it in Chrome. Never enter passwords or API tokens.
