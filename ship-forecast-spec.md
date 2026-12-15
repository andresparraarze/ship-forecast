# Ship Forecast: build spec (Atlassian Codegeist 2026)

Read this first. It is the full plan for what we're building. Ask before changing scope.

## Goal
Win Atlassian Codegeist 2026, **Software Teams** category ($15,000 first place), plus one bonus ($1,500). Entries: Best app with Atlassian MCP and Best Rovo agents (list both; only one can pay). Max win: $16,500.

**Deadline:** Tue Dec 22, 2026, 3:00 PM Toronto (12:00 PM Pacific). Submit before noon.
**Rules:** https://codegeist2026.devpost.com/rules

## The product, in one line
A weather forecast for a Jira release: "There's a 41% chance we ship v2.0 by Friday", with the reasons in plain words.

## The demo moment (what must wow non-technical judges)
1. Open a Jira release: a storm cloud, **41% by Friday**, and the 3 tickets causing it.
2. Drag two risky tickets out of the release: the storm turns **sunny at 83%**, live.
3. Ask Claude (via MCP) or the Rovo agent in Jira: "Will we make Friday?" It answers from the app.

## Why this wins
- Anyone understands "41% chance of rain". Judges get it in seconds.
- Real maths (Monte Carlo on real Jira history), not a hardcoded demo. Judges penalise "shallow wrappers or hardcoded demos".
- Matches Atlassian's own wording for this category: "ship with confidence", "deployment awareness".
- Past winners (2024, 2025) were focused, visual apps inside Jira/Confluence that solve an everyday problem.
- One set of actions powers the UI, the Rovo agent and the MCP server, so both bonuses are cheap.

## Judging (equal weight, after a pass/fail check)
Technical build, design, impact, innovation, presentation.

## Must-haves to submit
- Forge app using at least one Atlassian product, new or rebuilt on Forge after Oct 27, 2026.
- Install link with setup steps (judges install on their own site).
- Public YouTube video under 5 minutes.
- Devpost form: category, bonuses, how it meets the Forge rule.

## Stack
- **Forge** app, Custom UI in **React + TypeScript**, module `jira:projectPage`.
- Resolver uses `requestJira` (JQL + changelog).
- Forecast engine: plain TypeScript, shared by resolver and browser so what-ifs update instantly.
- Storage: Forge storage (data stays on Atlassian).
- AI: **Rovo** (free). Do not use Forge's built-in LLM, it is billed with no hackathon credits.
- Add `app.rovo` metadata now (required for `rovo:mcp` from Jan 5).
- Tests: Vitest with fixed seeds.

## Core features (about 25 h, working end to end by Fri Dec 18)
1. **Data:** read the release's tickets and 12 weeks of completed tickets.
2. **Forecast engine:** Monte Carlo (10,000 runs) on daily throughput. Output: chance of finishing by each date, plus 50/85/95% dates.
3. **Risk signals per ticket:** no update for 5+ days, blocked links, reopened, unassigned, added after the release started. Plain-language reasons.
4. **Thin-history fallback:** estimate from ticket counts, labelled "low confidence", so empty judge sites still work.
5. **UI:** animated weather card (sun / cloud / storm) with the big %, a chance-by-date curve, the risk list.
6. **What-if:** toggle tickets out of the release; forecast and weather update live.
7. **Actions:** `get_release_forecast`, `list_release_risks`, `simulate_scope_cut`.
8. **`rovo:agent`** "Release Forecaster" using those actions.
9. **`rovo:mcp`** module exposing the same actions. Connect Claude via `https://mcp.atlassian.com/forge/<appId>` after turning on "Expose tools via external MCP endpoint" in site admin.

## Optional extras (decide Friday, in this order)
- **"Make Friday safe" (+3 h):** in Claude, ask to make Friday safe; via MCP it proposes moving 2 tickets to the next release; user approves; page turns sunny live. Needs one write action with a confirm step.
- **Hurricane cone (+4 h):** release date as a storm track with a cone of uncertainty on a calendar.
- **Weekly weather report in Confluence (+3 h):** one-click forecast page for managers (adds a second product).
- **Three.js storm (+7 h):** 3D storm, each ticket a glowing particle, blocked ones flash like lightning. Must run on judges' laptops inside Jira; keep the 2D page as fallback.

- **Track record (+4 h):** replay the team's last 3 releases using only data known at the time ("would have called v1.8 within 2 days"). Proves the forecast works.
- **Ticket impact panel (+3 h):** `jira:issuePanel` on every ticket: "This ticket alone lowers v2.0's chance by 12 points" (leave-one-out simulation).
- **Storm warning (+3 h):** Forge scheduled trigger, daily. When the chance drops sharply (e.g. 80% to 55%), warn the release owner in Jira and name the cause.

**Priority after the core:** 1. Make Friday safe, 2. Track record, 3. Ticket impact panel, 4. Hurricane cone, 5. Storm warning, 6. Confluence report, 7. Three.js storm. Core + first two is about 32 h. Not everything fits; stop where Friday's progress says to.

## Day-by-day
- **Mon Dec 14 (Parra):** registered on Devpost (done). Install Node 20+ and `npm install -g @forge/cli`, create an Atlassian API token, `forge login`. Get the Codegeist dev site with `forge site provision` (Jira, Confluence, JSM, Rovo Enterprise and seeded demo data; 90 days; only one active site, so use it for everything). Install apps there with `forge install --demo-site`. Check that the setup steps on the Codegeist resources page still match.
- **Tue Dec 15:** `forge create` (Custom UI, Jira project page), deploy, install. Seed ~150 tickets over 12 weeks via CSV import with backdated Created/Resolved dates, plus a "v2.0 Launch" release due on a Friday 2 weeks out with deliberately risky tickets. **Verify backdated dates stick.** Resolver reads data.
- **Wed Dec 16:** forecast engine, risk signals, thin-history fallback, unit tests.
- **Thu Dec 17:** weather card, chance-by-date curve, risk list, live what-if.
- **Fri Dec 18:** actions, Rovo agent, MCP module, test Claude over MCP. **Milestone: full flow works.**
- **Sat Dec 19:** design polish, empty/loading/error states, permission checks (users only see tickets they can see). Extras if time.
- **Sun Dec 20:** deploy to production, sharing on, install link. **Install on a second empty site** to test what judges see. README, screenshots, Devpost text draft.
- **Mon Dec 21:** record video.
- **Tue Dec 22:** Parra submits on Devpost before noon.

## Video script (under 4:30)
1. 0:00 Problem: "Every team gets asked: will we ship on time? Nobody really knows."
2. 0:30 Open Ship Forecast: storm, 41% by Friday, three reasons.
3. 1:30 Wow: drag two tickets out, storm turns sunny, 83%.
4. 2:15 Rovo in Jira: "What should we cut?"
5. 3:00 Claude via MCP: "Will v2.0 make Friday?"
6. 3:45 How it works: Monte Carlo on real Jira history, running on Atlassian. Who it's for.

## Risks and fallbacks
- **Fresh site has no history:** CSV import with backdated dates. Fallback: clearly labelled sample team history judges can load, plus low-confidence count-based forecast.
- **External MCP may not work on a free site:** same tools still run through the Rovo agent; the video shows MCP setup. Test Friday.
- **Judges must turn on MCP in site admin:** install steps must say so clearly.
- **MCP toggle bug (Atlassian forum, Dec 2026):** turning on MCP tools while the app is also on Confluence can fail. Install on Jira only, turn on the tools, then add Confluence.
- **External MCP clients:** read Jira with `asApp()` in action handlers; `asUser()` can fail without user consent (Atlassian's MCP tutorial).
- **Jira search:** use `/rest/api/3/search/jql`; the old `/search` endpoint is retired.

## Rules for the builder
- Keep it focused. Clarity in seconds beats features.
- No hardcoded demo data in the shipped forecast logic.
- Parra submits the Devpost form, accepts terms and posts the video himself.
