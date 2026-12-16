# Shipcast: notes for AI agents

The product spec is `../ship-forecast-spec.md`. Read it first and ask before changing scope.
Codegeist 2026 deadline: **Tue Dec 22, 2026, 12:00 PM Pacific**.

## Stack decisions (made; don't revisit)
- **Custom UI** (not UI Kit): React 19 + TypeScript + Vite in `static/forecast-ui`, built to `static/forecast-ui/dist`.
- Backend: TypeScript Forge functions in `src/` (the Forge CLI bundles them with ts-loader; keep `noEmit` out of `tsconfig.json`).
- `src/engine/` is pure TypeScript with **no Forge imports**. It is shared by the resolvers/actions and the browser (via the `@engine` Vite alias), so what-ifs run instantly client-side.
- `src/jira/parse.ts` holds the pure JSON-flattening helpers (unit-tested); `src/jira/client.ts` does the REST calls.
- No Forge LLM (it is billed). AI surfaces are Rovo (`rovo:agent`, actions) and `rovo:mcp`.
- No hardcoded demo values in the engine or shipped logic. Demo data comes from `seed/` via CSV import.
  One labelled exception: the UI's *sample team* (`static/forecast-ui/src/sample.ts`), offered on empty or thin
  projects, generated relative to today, never mixed with real data and never sent to Jira.

## Rules
- UI resolvers read Jira **asUser** (people only see what they can see). Rovo/MCP actions also use **asUser**; only when that fails (external MCP clients without user consent) they fall back to **asApp**, after a `/permissions/check` for the asking account (BROWSE_PROJECTS to read, EDIT_ISSUES to move tickets, ADD_COMMENTS to tell another team).
- Jira writes, all after the person confirms: `move_tickets_to_release` (fix versions only, at most 10 tickets) and storm-front comments (`notifyBlocker` resolver / `tell_blocking_team` action, one comment, only on a current front; checked server-side by `noticeFor`). Days off are the only other write.
- One Custom UI bundle serves every module; `main.tsx` routes on `extension.type`: project page, `jira:issuePanel`, `jira:globalPage` (portfolio), `jira:dashboardGadget` (card; `entryPoint === 'edit'` is the settings view) and Confluence `macro` (card; `macro.isConfiguring` is the settings view).
- Sample mode (sample team, sample portfolio) never calls Jira writes. Every surface offers it when it would otherwise be empty.
- Use `/rest/api/3/search/jql` (the old `/search` is retired) and `/search/approximate-count` for counts.
- Keep scopes minimal: currently `read:jira-work`, `read:jira-user`, `write:jira-work` (moving tickets between releases), `write:project.property:jira` (saving days off), `read:space:confluence` and `write:page:confluence` (the report). Adding a scope is a major version: `forge deploy --approve MAJOR_VERSION_RULE`, **and** `forge install --upgrade` on each site.
- Days off live in the project property `shipcast-days-off` (`{ "days": ["YYYY-MM-DD", …] }`). The app stores nothing else.
- Other teams: `getOtherTeams` fetches at most 3 other projects and 20 blockers each (history, in-progress count, To Do in rank order).
- Tests: Vitest with fixed seeds (`npm test`). Write the failing test first.

## Commands (run from this directory)
- `npm test` · `npm run typecheck` · `forge lint`
- `npm run deploy` (builds the UI, then `forge deploy --non-interactive -e development`)
- `forge install --non-interactive --upgrade --demo-site --product jira -e development` (after scope changes)
- `forge logs -e development --since 15m`
- Dev site: https://your-site.atlassian.net. The app's page is under a project's **More → Shipcast**.

## Browser steps
Flag anything that needs a browser. The user can do it, or Claude can do it in Chrome. Never enter passwords or API tokens.
