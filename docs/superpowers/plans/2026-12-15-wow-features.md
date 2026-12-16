# Time-lapse, Tell the other team, Portfolio map, Gadget and Macro: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add four judge-facing features to Shipcast: a forecast time-lapse with "what moved it", a confirmed comment to the blocking team, a site-wide portfolio weather map, and a forecast card for Jira dashboards and Confluence pages.

**Architecture:** The pure-TS engine (`ship-forecast/src/engine`) gains `timelapse.ts` and a comment narrator; the browser computes frames and portfolio forecasts from raw Jira data fetched by new resolvers. New Forge modules (`jira:globalPage`, `jira:dashboardGadget`, Confluence `macro`) reuse the single Custom UI bundle, routed in `main.tsx`.

**Tech Stack:** Forge (Custom UI, resolver, Rovo actions, rovo:mcp), React 19, TypeScript, Vite, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-15-wow-features-design.md`

## Global Constraints
- Paths below are relative to `ship-forecast/` unless they start with `docs/`.
- Engine stays pure TypeScript, no Forge imports; tests first with fixed seeds (`npm test`).
- Jira reads and writes run `asUser`; Rovo/MCP actions keep the existing asApp fallback with `/permissions/check`.
- No new scopes. If a module needs one, stop and ask the user.
- Nothing stored except the existing `shipcast-days-off` project property.
- Sample mode never writes to Jira; every new surface offers the sample when it would otherwise be empty.
- Copy: plain sentence case, no "→" in buttons, no all-caps labels; dates via `formatDay`.
- Demo safety: never finish tickets in PAY or PLTF, never edit PAY-159 (the recording is 2026-12-21).
- Cut-off: whatever isn't solid by Fri 2026-12-18 night is removed before the prod deploy.
- Commits: `git -c user.email="82328303+andresparraarze@users.noreply.github.com" commit` with the Co-Authored-By and Claude-Session trailers.

## Review Focus
- A release with no start date or started > 8 weeks ago: the time-lapse starts 40 working days back, not at an undefined day (Task 1 test `caps the replay at 40 working days`).
- A release with a due date already passed or no due date: no "How we got here" button, `timelapse` returns `[]` (Task 1 test `returns no frames without a future due date`).
- A front whose blocker was linked today: it appears only on today's frame, and `whatMoved` puts its cost under "other teams" (Task 1 test `ignores blockers before they were linked`).
- Posting a comment for a key that isn't one of the release's fronts (tampered call): refused, nothing posted (Task 3 test `refuses a key that is not a front`).
- Portfolio on a site where the person can browse projects without due-dated releases: the sample is offered, not an empty map (Task 5 test `offers the sample under two releases`).

---

### Task 1: Time-lapse engine

**Files:**
- Create: `src/engine/timelapse.ts`, `tests/engine/timelapse.test.ts`
- Modify: `src/engine/types.ts`, `src/engine/warning.ts`

**Interfaces:**
- Produces:
  - `types.ts`: `BlockerRef.linkedAt?: string | null`; `IssueSnapshot.reopenedAt?: string[]`.
  - `rebuildAt(data: ForecastData, day: DayString): ForecastData | null` — the release as it stood at the end of `day` (the body of `changeSince`'s rebuild, moved here; `changeSince` calls it). Also drops blockers whose `linkedAt` is after `day` (both in `issues[].blockedBy` and in `otherTeams[].blockers`).
  - `interface Frame { day: DayString; chance: number; weather: Weather; p50: DayString | null }`
  - `timelapse(data: ForecastData, runs = 2000): Frame[]` — one frame per working day from `max(release.startDate, subtractWorkingDays(today, 40, off))` to today inclusive; the last frame uses the real `forecastRelease(data, { runs })`.
  - `interface TimelineEvent { day: DayString; kind: 'added' | 'finished' | 'reopened' | 'waiting'; keys: string[] }` and `timelineEvents(data: ForecastData, from: DayString): TimelineEvent[]` (finished grouped per day; waiting uses blocker keys and `linkedAt`).
  - `interface Move { label: string; points: number }` and `whatMoved(data: ForecastData, from: DayString, runs = 2000): { from: number; to: number; moves: Move[] }` — sequential substitution, in this order and with these labels: `"Time passing"` (then's tickets and pace, today's date), `"Pace"` (today's pace), `"Work finished"` (drop tickets finished since), `"Work added"` (add tickets joined since), `"Other teams"` (remainder to the real now). Points are rounded to whole percentage points; moves with |points| < 1 are dropped.
- Consumes: `forecastRelease`, `subtractWorkingDays`, `startDay`, `workingDaysBetween` from existing engine.

- [ ] **Step 1: Write the failing tests** in `tests/engine/timelapse.test.ts` using `tests/fixtures.ts` helpers:
  - `rebuildAt matches the storm warning` — `changeSince(data, f).before` equals `forecastRelease(rebuildAt(data, since)!).chanceByDue`.
  - `one frame per working day ending today` — release started 10 working days ago → 11 frames, last `day === start`, last `chance === forecastRelease(data,{runs:2000}).chanceByDue`.
  - `caps the replay at 40 working days` — startDate null → 41 frames.
  - `returns no frames without a future due date` — `releaseDate` yesterday → `[]`.
  - `ignores blockers before they were linked` — blocker `linkedAt` = today: frames before today have no fronts effect (equal chance to the same data without `otherTeams`), and `whatMoved(...).moves` contains `"Other teams"` with negative points.
  - `events list added, finished, reopened and waiting` — fixture with one late-added ticket, two finished the same day, one `reopenedAt`, one linked blocker → four events with those keys, `finished.keys.length === 2`.
  - `moves add up` — `from + sum(points) ≈ to` within 2 points.
- [ ] **Step 2: Run** `npx vitest run tests/engine/timelapse.test.ts` — expect FAIL (module missing).
- [ ] **Step 3: Implement** `timelapse.ts`; refactor `changeSince` to call `rebuildAt`.
- [ ] **Step 4: Run** `npm test` — all pass (warning tests unchanged).
- [ ] **Step 5: Commit** "Time-lapse engine: rebuild any past day, frames, events, what moved it".

### Task 2: Time-lapse data and UI

**Files:**
- Modify: `src/jira/parse.ts`, `src/jira/client.ts`, `src/resolvers/index.ts`, `static/forecast-ui/src/api.ts`, `static/forecast-ui/src/App.tsx`, `static/forecast-ui/src/sample.ts`, `static/forecast-ui/src/styles.css`
- Create: `static/forecast-ui/src/Timelapse.tsx`
- Test: `tests/jira/parse.test.ts`, `tests/ui/sample.test.ts`

**Interfaces:**
- Produces:
  - `parse.ts`: `reopenTimes(changelog, categories): string[]`; `linkTimes(changelog): Map<string, string>` (blocker key → ISO time of the changelog item with `field === 'Link'` whose `to` is that key and whose `toString` contains "blocked by"); `toSnapshot` fills `reopenedAt` and `blockedBy[].linkedAt`.
  - `client.ts`: `getTimelineDone(jira, versionId): Promise<RecentDone[]>` — all done tickets in the release with changelog, capped at 400.
  - resolver `getTimeline({ versionId })` → `{ done: RecentDone[] }`; `api.ts` `fetchTimeline(versionId)`.
  - `Timelapse.tsx`: `<Timelapse data={ForecastData} onFrame={(f: Frame | null) => void} />` — button "How we got here", strip with chance line, event markers, playhead, pause/replay, drag-to-scrub; on finish shows "What moved it since {day}" waterfall and the line "Rebuilt from Jira's history. Tickets moved out of the release can't be seen." While playing, App passes the frame's chance/weather to the sky (sky accepts an optional `override?: { chance: number; weather: Weather; day: DayString }`).
  - `sample.ts`: sample team gets `recentlyDone` back to its start, one `reopenedAt`, and `linkedAt` on PLT-48 six working days ago, so its replay shows a storm forming.
- [ ] **Step 1: Failing tests** — `parse.test.ts`: `reopenTimes returns each done→open transition time`; `linkTimes finds when a blocker was linked`. `sample.test.ts`: `sample replay forms a storm` — first frame chance ≥ 0.75, last < 0.5, events include `waiting` with `PLT-48`.
- [ ] **Step 2: Run** them — FAIL.
- [ ] **Step 3: Implement** parse/client/resolver/api/sample, then `Timelapse.tsx` and the sky override (≈5 frames/s; `prefers-reduced-motion` → no autoplay). The button shows only when the release has a future due date; it fetches `getTimeline` on first press (sample mode uses sample data, no fetch), merges `done` into `recentlyDone`, computes frames in chunks via `requestAnimationFrame`.
- [ ] **Step 4: Run** `npm test`, `npm run typecheck`, UI `npx tsc --noEmit -p static/forecast-ui`; `npm run deploy`; check on dev PAY and on MP sample in Chrome (screenshot).
- [ ] **Step 5: Commit** "How we got here: replay the forecast and what moved it".

### Task 3: Tell the other team

**Files:**
- Modify: `src/engine/narrate.ts`, `src/jira/client.ts`, `src/resolvers/index.ts`, `src/actions/logic.ts`, `src/actions/index.ts`, `manifest.yml`, `static/forecast-ui/src/Fronts.tsx`, `static/forecast-ui/src/IssuePanel.tsx`, `static/forecast-ui/src/api.ts`, `static/forecast-ui/src/styles.css`
- Test: `tests/engine/narrate.test.ts`, `tests/actions/logic.test.ts`

**Interfaces:**
- Produces:
  - `describeFrontNotice(f: Forecast, front: Front, ctx: { projectName: string; releaseName: string; pageUrl: string | null }): string` — exact copy: `"{projectName} {releaseName} (due {formatDay(due)}) is waiting on this ticket: {blocks joined ', '}. Shipcast gives {Team} a {N}% chance of finishing it by {formatDay(neededBy)}, the last day that still works for the release. Without this wait, {releaseName} would be at {M}%."` + `" Forecast: {pageUrl}"` when given. Without a due date: `"... is waiting on this ticket: {blocks}. Shipcast expects {Team} to finish it {formatDay(likely)} at the earliest likely date."`
  - `client.ts`: `addComment(jira, issueKey, text): Promise<{ id: string }>` (ADF doc with one paragraph; link as text).
  - `logic.ts`: `noticeFor(data: ForecastData, blockerKey: string, ctx): { ticket: string; text: string } | Refusal-string` — returns an error message when `blockerKey` is not among `forecastRelease(data).fronts`.
  - resolver `notifyBlocker({ versionId, blockerKey })` → `{ ok: true, key, url } | { ok: false, message }`; resolver `previewNotice({ versionId, blockerKey })` → `{ text }`.
  - Rovo/MCP action `tell_blocking_team` (`actionVerb: CREATE`, inputs `ticket` required, `projectKey`, `release`), function `tell-blocking-team` → handler `index.tellBlockingTeam`; agent prompt line: `"Let Platform know", "Tell the other team" -> tell_blocking_team (only after the person confirms the ticket)`.
  - `Fronts.tsx`: per front a "Tell {Team}" button → inline preview (the text) + "Post comment on {KEY}" / "Cancel"; after posting "Posted on {KEY}" link. Sample: button "Post comment" disabled with "Sample team: nothing is posted".
- [ ] **Step 1: Failing tests** — `narrate.test.ts`: `front notice names the release, the chance and the cost` (fixture → exact string); `logic.test.ts`: `refuses a key that is not a front`; `notice for a front`.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** engine → client → resolvers → action + manifest → UI.
- [ ] **Step 4: Run** tests, typecheck, `forge lint`, deploy dev; in Chrome on **MP sample** check preview + disabled button; on PAY check the preview only (**do not post on PLTF-71 before recording** — posting is fine during the video). Test posting once on PAYT (Payments Test) only if it has a cross-team blocker; otherwise rely on tests.
- [ ] **Step 5: Commit** "Tell the other team: a confirmed comment on the blocker".

### Task 4: Portfolio engine and data

**Files:**
- Create: `src/engine/portfolio.ts`, `tests/engine/portfolio.test.ts`
- Modify: `src/jira/client.ts`, `src/resolvers/index.ts`, `static/forecast-ui/src/api.ts`

**Interfaces:**
- Produces:
  - `interface PortfolioRelease { projectKey: string; projectName: string; release: ReleaseInfo; forecast: Forecast }`
  - `interface PortfolioLink { from: string /* blocking projectKey */; to: string /* projectKey waiting */; blocker: string; chanceInTime: number }`
  - `portfolioLinks(items: PortfolioRelease[]): PortfolioLink[]` — one link per front whose `projectKey` differs from the item's; `from` may be a project not in `items` (drawn as a row with no release).
  - `client.ts`: `listPortfolio(jira): Promise<{ projectKey: string; projectName: string; release: ReleaseInfo }[]>` — projects via `/rest/api/3/project/search?maxResults=50&orderBy=-lastIssueUpdatedTime`, each project's soonest unreleased version with a future `releaseDate` (`/project/{key}/version?status=unreleased`), at most 8, sorted by due date.
  - resolvers `getPortfolio()` → that list; `getForecastData` accepts an optional `projectKey` payload when the context has no project (global page).
  - `api.ts`: `fetchPortfolio()`, `fetchForecastDataFor(projectKey, versionId)`.
- [ ] **Step 1: Failing test** `portfolio.test.ts`: `links each front to the team it waits on`; `skips fronts within the same project`.
- [ ] **Step 2–4:** run (FAIL) → implement → `npm test` + typecheck.
- [ ] **Step 5: Commit** "Portfolio: list releases across projects and link storm fronts".

### Task 5: Portfolio weather map UI

**Files:**
- Create: `static/forecast-ui/src/Portfolio.tsx`, `static/forecast-ui/src/samplePortfolio.ts`
- Modify: `manifest.yml` (`jira:globalPage` key `ship-forecast-portfolio`, title "Shipcast portfolio", resource `main`, resolver `resolver`), `static/forecast-ui/src/main.tsx` (route `jira:globalPage` → `<Portfolio />`), `static/forecast-ui/src/styles.css`
- Test: `tests/ui/samplePortfolio.test.ts`

**Interfaces:**
- Produces: `samplePortfolio(nowIso: string): PortfolioRelease[]` — Checkout (Spring launch, storm, waits on PLT-48), Platform (Infra hardening, cloudy), Mobile (App 5.0, sunny, waits on DATA-12), Data (Pipelines Q1, cloudy); built from `sampleTeam`'s generators.
  `Portfolio.tsx`: SVG map, x = calendar from today to max(due, p85) with week ticks, one row per project; weather symbol + "{%}" + release name at the due date; faint band p50→p85; front lines as cold-front polylines (blue line with triangles pointing at the waiting release) from the blocking row to the waiting release, labelled "{blocker} · {N}% in time"; click a release → `router.navigate` to that project's Shipcast page; releases fade in as they load; sample banner like the project page; a short legend.
- [ ] **Step 1: Failing test** `samplePortfolio.test.ts`: `has four releases and two fronts`; `offers the sample under two releases` (export `shouldOfferSample(count: number): boolean` from `samplePortfolio.ts`, true for < 2).
- [ ] **Step 2–3:** run (FAIL) → implement data, then the map.
- [ ] **Step 4:** tests, typecheck, lint, deploy dev (adding a module: `forge install --upgrade` if the CLI asks), check in Chrome: dev site (PAY + PLTF + others) and judge site via sample.
- [ ] **Step 5: Commit** "Portfolio weather map".

### Task 6: Forecast card, dashboard gadget and Confluence macro

**Files:**
- Create: `static/forecast-ui/src/Card.tsx`, `static/forecast-ui/src/CardConfig.tsx`
- Modify: `manifest.yml`, `static/forecast-ui/src/main.tsx`, `src/resolvers/index.ts`, `static/forecast-ui/src/styles.css`

**Interfaces:**
- Produces:
  - `Card.tsx`: `<Card data={ForecastData} pageUrl={string | null} sample={boolean} />` — small sky, %, "{release} by {due}", `describeLikely`, top front (`describeFront`) or top risk, "Open in Shipcast".
  - `CardConfig.tsx`: project + release pickers (from `getPortfolio` list plus `getReleases` for a chosen project), "Show the sample team" option, saves via `view.submit({ projectKey, versionId } | { sample: true })`.
  - Gadget: `jira:dashboardGadget` key `ship-forecast-gadget`, title "Shipcast forecast", `resource: main`, `edit: { resource: main }`; `main.tsx` routes on `extension.type === 'jira:dashboardGadget'` and `extension.entryPoint === 'edit'`.
  - Macro: Confluence `macro` key `ship-forecast-macro`, title "Shipcast forecast", `resource: main`, `config` per Forge's Custom UI macro config docs (verify first; fallback: unconfigured macro shows `CardConfig` to editors and saves via `view.submit`). Resolver reads Jira with `asUser().requestJira` from the Confluence install; on failure the card says "Shipcast can't reach Jira from here" and links to the Jira page.
- [ ] **Step 1:** Read Forge docs for `jira:dashboardGadget` edit/config and Confluence `macro` Custom UI config (Chrome); note exact manifest keys in the commit message.
- [ ] **Step 2:** Implement gadget; deploy dev; add it to a dev dashboard in Chrome; screenshot.
- [ ] **Step 3:** Implement macro; deploy; insert on a dev Confluence page; screenshot. Cut the macro if cross-product Jira reads fail and can't be fixed in two hours.
- [ ] **Step 4:** tests, typecheck, lint.
- [ ] **Step 5: Commit** "Forecast card on Jira dashboards and Confluence pages".

### Task 7: Ship

**Files:** `README.md`, `PRIVACY.md` (comment posting), `ship-forecast/AGENTS.md`, `submission-drafts.md` (local), memory.
- [ ] Docs: features table rows for the four features; tools table adds `tell_blocking_team` (Changes Jira: **Yes**, one comment); privacy "What it changes" adds the comment; install steps mention the portfolio page (Apps menu), gadget and macro.
- [ ] Video script: add beats (time-lapse ~15 s, Tell Platform ~15 s, portfolio ~10 s), trim MCP to fit under 5:00.
- [ ] Full checks, commit, push; prod deploy (`npm run build:ui && npx forge deploy --non-interactive -e production`), `forge install --upgrade` on the judge site if needed; check judge site in Chrome (portfolio sample, gadget).
