<img src="ship-forecast/assets/shipcast-icon.png" alt="" width="96" align="right">

# Shipcast

**A weather forecast for your Jira release.** "There's a 41% chance v2.0 ships by Thursday", with the reasons,
a live what-if, and the same answers in Rovo and in Claude over MCP.

Shipcast replays your team's real finishing pace from the last 12 weeks in 10,000 simulated futures and turns
the result into weather anyone understands: sunny (75% or more), cloudy (50 to 74%) or a storm (under 50%).

Built on Atlassian Forge for Codegeist 2026 (Apps for Software Teams).

## What you get

| Where | What it does |
|---|---|
| **Project page** (Jira) | The release's chance of shipping by its due date as an animated sky, a chance-by-date curve, and the open tickets ranked by risk with plain reasons ("Blocked by PAY-153, which isn't done", "No update for 9 days"). |
| **Storm fronts** | When a ticket is blocked by work in another project, Shipcast forecasts that team too: its own pace, what it's already working on and how far down its backlog the blocker sits. The release can't finish until the blocker is done, so the main forecast includes the wait, and the page names it: "PAY-159 is waiting on Platform's PLTF-71. Platform has a 40% chance of finishing it by Wed, Dec 23." It also says what the release would look like without the wait. |
| **Tell the other team** | Each storm front has a *Tell Platform* button. It shows the exact comment first (which release is waiting, the other team's chance of finishing in time, what the wait costs, and a link to the forecast) and posts it on their ticket, as you, only when you confirm. |
| **How we got here** | Replays the release's forecast day by day, rebuilt from Jira's history: the sky changes as tickets were added, finished, reopened or started waiting on another team, with markers on a strip you can scrub. When it stops, *What moved it* splits the change since the release was last sunny into time passing, pace, work finished, work added and other teams. |
| **Days off** | Project admins add holidays and other days the team won't work, right under the forecast. Every forecast for that project skips them, and the calendar shows them hatched. |
| **Storm warning** | Rebuilds the forecast as it stood a week ago from Jira's own history and, when the chance has fallen 15 points or more, says so under the sky and names the cause: tickets added (by key) or the pace slipping. Nothing is stored. |
| **3D storm** | A switch on the sky turns the forecast into a storm you can watch: every open ticket swirls around the eye, risky ones glow amber, blocked ones flash with lightning, and the sky darkens as the chance falls. Hover a ticket to see its key. It follows the what-if, loads only when switched on, and falls back to the flat sky without WebGL; with reduced motion it stays still. |
| **Where it lands** | The forecast as a hurricane cone on a calendar: how likely each day (or week, for long releases) is to be the finish, the span where 9 in 10 simulated futures finish, the most likely day and the due date. |
| **What-if** | Drag tickets into *Left out* (or click *Leave out*) and the sky, the curve and the dates update instantly. Nothing changes in Jira. When the forecast isn't sunny, it suggests the fewest tickets to leave out to make it sunny. |
| **Track record** | Replays the project's last finished releases from two weeks before each due date, using only what was known then, and shows how close the forecast came. |
| **Ticket panel** | Inside any ticket: its release's chance, what the chance would be without this ticket, its risks, and which tickets are waiting on it. |
| **Rovo agent** | *Release Forecaster*: "Will we ship on time?", "What's at risk?", "Make Friday safe". It proposes which tickets to move to the next release and moves them only after you confirm. |
| **Portfolio weather map** | *Apps* → *Shipcast portfolio*: the next release of up to 8 projects on one calendar, each a weather symbol at its due date, with storm-front lines between teams that wait on each other. Click a release to open its forecast. |
| **Dashboard gadget and Confluence macro** | A compact live forecast card for one release on a Jira dashboard (*Shipcast forecast* gadget) or a Confluence page (type `/Shipcast`). |
| **Confluence report** | *Share to Confluence* on the page writes this week's forecast as a new Confluence page in a space you pick: the weather, what changed, the likely dates, the riskiest tickets as live Jira cards, and the track record. |
| **MCP tools** | The same seven tools for Claude or any MCP client, through Atlassian's MCP endpoint. |

## Try it quickly

After [installing](#install-about-5-minutes) (one link, no configuration), there are two ways to see Shipcast at work on a new site:

- **In one click:** open any space's **Shipcast** tab and click **See it with a sample team**. Nothing is written to Jira.
- **On real tickets, with Rovo and MCP:** import [one file](demo/README.md). It adds two demo teams with 20 weeks of
  history, a release heading for a storm and a wait on another team. No field mapping, no scripts, and the dates always
  fit the day you import it.

## Install (about 5 minutes)

You need to be a site admin of an Atlassian Cloud site with Jira. Rovo and MCP steps need Rovo on the site.

1. **Install the app.** Open the [installation link](https://developer.atlassian.com/console/install/f9c99c3f-2b4f-4b2f-8685-6a1cf4e97d09?signature=AYABeN9F%2FGou0EVH7orEAsTaSWUAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB%2BJ71sixHiBRwIg59Rjj6ZgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDLzYasPHK9GsfU7oYQIBEIA71UR0VqbzrVLWJbyNFdjRPxt3tH4b5WgwEFY5vo7olbQpuy2xZNp3qhpA%2Fafl3zZn5iIrDrR9Ecubao0AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgHZYMZW2ZYPW7d4uPMsyoXtAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMHUWRs160uB7zerBpAgEQgDusJz3%2F2N7QDw27F5JO1LbOhPQDuLEQ2R3vnafPwM4CtL8ZSJ9B6Bhy4GyzGEGN6RrJgu2ZGz7Dps%2BxJwAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAaBngUPBXXboyY53Gel3XWwAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAy45IrG5pUdGNWuodICARCAO3pYLsP08CmSOsvYs%2BFxMPdIZUdyDM3Bq6Za%2FbbHqYut106B80aYPOUgH1dBXG31CeFC2gGALUzXQtwfAgAAAAAMAAAQAAAAAAAAAAAAAAAAAJrrEODp3c%2B%2BkPrXOROm%2FQz%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJjho353gxuSJJjFjmP5NAP1%2FUJQtmxMwmKunTJbzcC1LArxK3x5AUtBO%2BLzcN%2BfM90D8ejMcMJ8rFY7fFN8gncUWw%3D&product=jira&product=confluence).
   Choose your site, choose **Jira**, and approve the permissions (see [Permissions](#permissions-and-privacy)).
   If your new site opens in Confluence, switch to Jira with the app switcher at the top left.
2. **Add the page to a space.** Jira now calls projects *spaces*. Shipcast is a tab inside a space, not an entry
   in the left-hand **Apps** menu. Open a space and look for the **Shipcast** tab: new spaces often get it
   automatically, and when the space has many tabs it sits at the end of the bar under **More**. If it isn't
   there, click **+** → **Apps** → **Shipcast** → **Add to navigation**.
3. **Give it a release.** If the space has no releases yet, the Shipcast tab says so and lists these steps:
   in the tab bar click **+** → **Releases** → **Add to navigation**, create a release with a due date, and set it as
   the **Fix versions** of its tickets.
4. **Ticket panel (optional).** Open any ticket. Under its title, click the apps button and choose **Shipcast**.
   Jira adds the panel to that ticket.
5. **Rovo agent (optional).** Click **Ask Rovo**, open the agent picker, and choose **Release Forecaster**.
   Try "Will we ship our next release on time?" or "Make our due date safe".
6. **Claude or another MCP client (optional).**
   1. In [Atlassian Administration](https://admin.atlassian.com): **Apps** → **Sites** → your site → **Connected apps**
      → **Shipcast**, and turn on its tools. They are off by default.
   2. In your MCP client, add a remote MCP server with this URL, then sign in and pick your site:
      ```
      https://mcp.atlassian.com/forge/f9c99c3f-2b4f-4b2f-8685-6a1cf4e97d09
      ```
      For Claude Code: `claude mcp add --transport http shipcast https://mcp.atlassian.com/forge/f9c99c3f-2b4f-4b2f-8685-6a1cf4e97d09`
   3. Known Atlassian issue: turning on the tools can fail if the app is also installed on Confluence.
      Install on Jira only, turn the tools on, then add Confluence if you want it.
7. **Confluence report and macro (optional).** Do this after step 6. Open the installation link again, choose your site and
   **Confluence**, and approve. Then on the Shipcast page, click **Share to Confluence**, pick a space, and
   click **Create report**. Without this step, the button explains that Confluence isn't connected. To put a live
   forecast card on any Confluence page, type `/Shipcast` in the editor and pick a project and release.
8. **Portfolio and dashboard (optional).** The portfolio weather map is in Jira's left-hand **Apps** menu as
   **Shipcast portfolio**. On any Jira dashboard, **Add gadget** → **Shipcast forecast** shows one release's forecast.
   Both offer the sample when your site has nothing to show yet.

### No history on your site?

Shipcast still works: with fewer than 15 tickets finished in the last 12 weeks it estimates from the release's own
pace and says so ("Low confidence"). Click **See it with a sample team** (or **try Shipcast with a sample team** on a
space with no releases) to explore the full page with a made-up team: a storm, a storm front, the cut that makes it
sunny and a track record. The sample is clearly labelled, lives only in your browser, and changes nothing in Jira.

To use the Rovo agent, the portfolio map or the MCP tools on real tickets, import the demo teams:
[`demo/README.md`](demo/README.md) (one file, about five minutes).

## How the forecast works

1. **Pace.** Count how many tickets the project finished on each working day of the last 12 weeks (or since its
   first finished ticket, for a young project). Weekend work counts toward the next Monday.
2. **Simulate.** In each of 10,000 runs, draw a random past day's count for every future working day until the
   release's open tickets run out. The spread of finish days is the forecast: the chance of finishing by each date,
   plus the most likely (50%), 85% and 95% dates.
3. **Weather.** The chance of finishing by the release's due date: sunny ≥ 75%, cloudy ≥ 50%, storm below.
4. **Other teams.** For each open ticket blocked by another project's ticket, simulate that project too, in the same
   10,000 runs: its own pace, its work in progress first, then its backlog in rank order down to the blocker. The
   blocked ticket can start one working day after the blocker is done, so each run finishes no earlier than that.
5. **Days off.** Days the project marked as off are skipped, both when counting the pace and when simulating ahead.
6. **Risks.** Each open ticket is checked for: blocked by unfinished work, no update for 5+ days, reopened,
   unassigned, added after the release started. Riskiest first.
7. **Thin history.** Under 15 finished tickets, it switches to an estimate from the release's own pace (or an assumed
   one ticket a day on an empty site) and labels the forecast low confidence.

The engine is plain TypeScript (`ship-forecast/src/engine`), shared by the Forge functions and the browser, so what-ifs
run instantly on the page. A fixed random seed keeps the numbers stable between reloads.

## Rovo and MCP tools

| Tool | Changes Jira? | What it returns |
|---|---|---|
| `get_release_forecast` | No | Chance by the due date, likely / 85% / 95% dates, tickets left, pace, top risks, other teams the release is waiting on (with their chance of being in time and the chance without the wait), and a storm warning if the chance fell sharply this week |
| `list_release_risks` | No | Storm fronts first (tickets waiting on other teams), then the riskiest open tickets with reasons |
| `simulate_scope_cut` | No | How the chance changes if the given tickets were left out |
| `suggest_scope_cut` | No | The fewest tickets to move to the next release to make the forecast sunny |
| `move_tickets_to_release` | **Yes**: fix versions only | Moves the confirmed tickets (at most 10) to a later release and returns the new chance |
| `tell_blocking_team` | **Yes**: one comment | Posts one comment on another team's ticket the release is waiting on (only a current storm front), after you confirm the ticket |
| `get_track_record` | No | How the forecast would have called the last finished releases |

Every tool takes a project key and a release name (both optional on a Jira page).

## Permissions and privacy

- **Scopes:** `read:jira-work` and `read:jira-user` to read releases, tickets and their history;
  `write:jira-work` only to move tickets (`move_tickets_to_release`) and to post a confirmed storm-front comment; `write:project.property:jira` only to save a project's days off;
  `read:space:confluence` and `write:page:confluence` only to
  list spaces and create the report page when you click *Share to Confluence*.
- **Runs as you.** The page, the ticket panel and the tools read Jira as the signed-in person, so they only see what
  that person can see. If an MCP client hasn't been granted per-user consent, the tools fall back to the app's access
  only after Jira confirms the asking person may browse the project (and edit tickets, to move them, or comment, to
  tell another team). In that case Jira shows the change as made by the Shipcast app rather than by the person.
- **Nothing is stored outside Jira.** Every forecast is computed from Jira when you open it. The one setting, a
  project's days off, is saved in Jira itself as a project property, and only project admins can change it.
  Nothing is sent outside Atlassian's platform. See [PRIVACY.md](PRIVACY.md) and [TERMS.md](TERMS.md).
- Runs entirely on Atlassian Forge (eligible for *Runs on Atlassian*).

## Development

```bash
cd ship-forecast
npm install && npm --prefix static/forecast-ui install
npm test            # engine, Jira parsing and action logic (Vitest)
npm run typecheck
npm run deploy      # builds the UI and deploys to the development environment
forge install --upgrade --site <your-site>.atlassian.net --product jira -e development   # after scope changes
```

Layout:

```
ship-forecast/
  manifest.yml            project page, ticket panel, Rovo agent, 7 actions, MCP module
  src/engine/             forecast, other teams (fronts), risks, scope-cut planner, calendar cone, track record replay, wording (pure TypeScript)
  src/jira/               REST client (/search/jql) and JSON parsing
  src/resolvers/          functions behind the page and the ticket panel (asUser)
  src/actions/            Rovo / MCP actions
  src/report/, src/confluence/   Confluence weekly report page (storage format) and its REST calls
  static/forecast-ui/     React + Vite Custom UI (page, ticket panel, days-off editor, sample team, 3D storm with three.js)
  seed/                   demo data generators (demo.ts writes ../demo/shipcast-demo.json)
  tests/
demo/                     the importable demo teams and how to use them
```
