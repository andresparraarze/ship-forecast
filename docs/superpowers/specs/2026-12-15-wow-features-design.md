# Shipcast: time-lapse, "Tell the other team", portfolio map, gadget and macro

Date: 2026-12-15. Deadline: Tue 2026-12-22 noon PT; video recorded Mon 2026-12-21.

## Intent
Win Codegeist. Judging weighs technical build, design, impact, innovation and presentation equally. Innovation is
the weakest score (Monte Carlo forecasting exists elsewhere), and the video needs moments people remember. The user
asked for all four additions and wants judges never to see an empty screen: every new surface offers the sample.

## Goals
1. **Time-lapse ("How we got here").** Replay a release's forecast day by day from its start (at most 8 weeks
   back) to today, rebuilt from Jira history, with the events that moved it and a breakdown of why it moved.
2. **Tell the other team.** From a storm front (page, ticket panel, Rovo/MCP), post one comment on the other
   team's blocker that says what is waiting on it and the chance it lands in time. Only after the person confirms.
3. **Portfolio weather map.** A site-wide Jira page showing the open releases of several projects at once, on their
   due dates, with storm-front lines between teams that block each other.
4. **Dashboard gadget and Confluence macro.** A compact live forecast card for a chosen project and release.

## Non-goals
- No storage (still nothing but the days-off project property). No new scopes if avoidable.
- No sprints, no notifications/scheduling, no editing of the comment's wording beyond what's shown.
- The portfolio map isn't a full org-planning tool: at most 8 projects, one release each.

## Anti-goals
- A time-lapse that invents history it can't see (it must say what it can't know).
- Anything posting to Jira without an explicit click/confirm. Sample mode never writes.
- Breaking the PAY recording setup: nothing here may finish tickets or touch PAY-159.

## Approaches considered
- **Time-lapse compute:** (a) server computes every frame; (b) server sends the raw history once, the browser
  rebuilds and simulates each day. **Picked (b)**: the engine already runs in the browser, frames stream as they
  compute, no function timeouts.
- **Portfolio data:** (a) one resolver computing all forecasts; (b) the page lists projects, then fetches each
  project's forecast data in parallel and simulates client-side. **Picked (b)**: progressive, reuses
  `getForecastData`, no 25 s function limit.
- **Gadget/macro:** separate bundles vs the same Custom UI bundle routed by module type. **Picked: same bundle**
  (`main.tsx` already routes page vs panel).

## Design

### 1. Time-lapse
- **Data:** new resolver `getTimeline(versionId)` returns every finished ticket in the release (`RecentDone`,
  capped at 400) and, for open tickets, dated events from the changelog: reopened at, blocker linked at.
  `IssueSnapshot` gains optional `reopenedAt?: string[]` and `blockedBy[].linkedAt?: string | null`.
- **Engine (`src/engine/timelapse.ts`):** `rebuildAt(data, day)` generalises the warning's rebuild (the
  warning then calls it): tickets that had joined by `day` and weren't finished, the pace window ending that day,
  other teams' queues pushed back by what they've finished since, blockers only if linked by then.
  `timelapse(data, opts)` yields frames `{ day, chance, weather, p50 }` for each working day from
  max(release start, 8 weeks ago) to today, using 2,000 runs per frame (seeded, stable).
  `events(data)`: added (key), finished (count per day), reopened (key), waiting on (blocker key).
  `whatMoved(data, fromDay)`: sequential substitution from the forecast then to now:
  time passing → pace change → work finished → work added → other teams (remainder), in points.
- **UI:** a "How we got here" button on the sky. Pressing it plays the sky through the frames (~5 frames/s, the
  existing animated number and sky transitions), with a strip under the sky: a chance line over the days, event
  markers, a playhead, pause/replay and drag-to-scrub. When it stops, a "What moved it since {day}" waterfall
  (bars in points, signed, plain labels). Reduced motion: no autoplay, the scrubber still works.
- **Honesty line:** "Rebuilt from Jira's history. Tickets moved out of the release can't be seen."

### 2. Tell the other team
- **UI:** each storm front gets "Tell {Team}". It opens a preview of the comment and a "Post comment on {KEY}"
  button; after posting: "Posted on {KEY}" with a link. Sample mode: the preview shows, the button is disabled
  with "Sample team: nothing is posted".
- **Comment text (engine, `describeFrontNotice`):** "{Project} {release} (due {date}) is waiting on this ticket:
  {blocked keys}. Shipcast gives {Team} a {N}% chance of finishing it by {neededBy}, the last day that still
  works for the release. Without this wait, {release} would be at {M}%." plus a link back to the forecast page.
- **Backend:** resolver `notifyBlocker(versionId, blockerKey)` recomputes the forecast server-side (the text is
  never taken from the browser), checks the key is one of the fronts, and posts the comment `asUser`
  (`write:jira-work`, already granted). Rovo/MCP action `tell_blocking_team(project, release, ticket)` does
  the same after Rovo's confirmation (`actionVerb: CREATE`), and `get_release_forecast` mentions it's possible.

### 3. Portfolio weather map
- **Module:** `jira:globalPage` "Shipcast portfolio" (Apps menu). Resolvers `getPortfolio()` lists up to 8
  projects the person can browse that have an open release with a due date (soonest per project), and
  `getForecastData` accepts an explicit `projectKey` for this page.
- **Layout:** a weather-map canvas: x is the calendar (today → furthest due date), one row per project.
  Each release is a weather symbol at its due date with its % and name; its likely-finish span is a faint band.
  Storm fronts are drawn as meteorological front lines (triangles) from the blocking project's row to the release
  waiting on it, labelled with the blocker key and its chance in time. Click a release to open its project page.
  Releases appear as their forecasts finish.
- **Sample:** under 2 projects with due-dated releases, it offers (and on an empty site defaults to) a sample
  portfolio: Checkout, Platform, Mobile, Data with two fronts, labelled like the sample team.

### 4. Dashboard gadget and Confluence macro
- **Shared view (`Card.tsx`):** small sky, the %, "{release} by {due}", most likely day, the top storm front or
  top risk, and "Open in Shipcast".
- **Gadget:** `jira:dashboardGadget` with an edit view (project and release pickers) saved through
  `view.submit`, read back from the gadget config in context.
- **Macro:** Confluence `macro` with a config (project and release) and a Custom UI view calling Jira
  (`requestJira` from the Confluence install; the app is installed on both). If Jira isn't reachable from
  Confluence, the macro says so and links to the Jira page. Exact config mechanism to verify against Forge docs
  first; fallback is an in-macro picker for editors.
- **Sample:** an unconfigured gadget/macro offers "Show the sample team".

## Order and cut-off
1. Time-lapse (Wed) → 2. Tell the other team (Thu am) → 3. Portfolio map (Thu pm–Fri) → 4. Gadget, then macro
(Fri). Whatever isn't solid by Fri 2026-12-18 night is cut. Sat: polish, docs, video script, prod deploy.

## Constraints
- Engine stays pure TS, test-first, fixed seeds. asUser everywhere; actions keep the asApp fallback rules.
- New modules don't change scopes. If any turns out to need a scope, stop and ask.
- Demo data rules: nothing finished in PAY or PLTF before recording; don't edit PAY-159.

## Left to the builder
Visual details within the existing design language (Big Shoulders numerals, Atlassian tokens), frame rate,
exact copy within the patterns above.
