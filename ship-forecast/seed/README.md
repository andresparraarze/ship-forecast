# Demo data generators

**To try Shipcast, you don't need this folder.** Import the ready-made file instead: [`demo/README.md`](../../demo/README.md).

- `demo.ts` writes that file (`npx tsx seed/demo.ts`). `--calibrate <open tickets>` looks for a seed that tells the story
  on every weekday; put the result in `KNOBS`.
- `generate.ts` wrote the CSV files behind the demo video. The notes below are kept for the record.

## The video's data: Payments team

`generate.ts` writes a CSV for Jira's admin CSV importer and checks it against the real engine.

```
npx tsx seed/generate.ts --today <import day> --now <recording day> --calibrate
```

`--calibrate` picks the seed whose **v2.0 Launch** forecast at `--now` is closest to 41% before, and 83% after, cutting the top two risks. It prints the seed: pass it back with `--seed` to regenerate the same file.

### Import steps (tested 2026-12-14 on a Codegeist dev site, your-site.atlassian.net)
1. Create a **company-managed Scrum** space (To Do / In Progress / Done) with the key you want (final: `PAY`).
2. Settings → System → **External system import** → CSV (`/secure/admin/ExternalImport1.jspa`). Upload the CSV.
3. Setup: pick the project, date format `yyyy-MM-dd HH:mm`.
4. Fields: Assignee→Assignee (tick *Map field value*), Blocks→Link "Blocks", Created→Date Created,
   Fix Version→Fix versions, Issue Id→Work item Id, Issue Type→Work type, Labels→Labels,
   Resolution→Resolution, Resolved→Date Resolved, Status→Status, Summary→Summary, Updated→Date Modified.
5. Values: map each assignee name to that user's **account ID** (look up with
   `/rest/api/3/user/search?query=<name>`), so the importer never creates users.
   Statuses map 1:1. Then Begin Import (~2 minutes for 172 tickets).
6. Set release dates (Releases page, or `PUT /rest/api/3/version/{id}`):
   v1.8 2026-09-21 → 2026-10-30 released · v1.9 2026-11-02 → 2026-11-27 released ·
   v2.0 Launch 2026-11-30 → 2026-12-24 · v2.1 2026-12-28 → 2027-01-22.
7. Open the app's tab: it is usually already there (under **More** if the bar is full); if not, **+ → Apps → Shipcast → Add to navigation**.
   (Judges need this step too. Put it in the install instructions.)
8. By hand, so the changelog records them:
   - Add **v2.0 Launch** to the ticket labelled `add-to-v2.0-after-import` (Instalments). This gives "added after the release started".
   - Move **Split payments** to Done and back to To Do. This gives "reopened".

### What the importer keeps and what it doesn't
- Kept: **Created**, **Resolved**, status, resolution, fix versions, assignees (via account IDs) and **Blocks links in the right
  direction** ("PAY-159 is blocked by PAY-158"). Keys follow row order (Issue Id 1 → KEY-1) in a fresh project.
- **Not kept: Updated.** Every ticket gets the import time. So "no update for N days" comes from real
  time passing after the import. To show it in the video, import **about a week before recording**, then shortly before
  recording touch the normal open tickets (for example, a bulk edit), leaving Apple Pay and Split payments untouched.
- Dates are read in the importing user's time zone. That doesn't matter at day granularity.
- Nothing may be finished in the demo project between import and recording; the calibration assumes no new work.

### The Platform team (storm front)
A second project whose ticket Apple Pay waits on, so the page shows a storm front from real Jira data.

```
npx tsx seed/generate.ts --today <import day> --now <recording day> --platform [--seed <PAY seed>]
```

It builds about 80 Platform tickets (12 weeks of history, 3 in progress, a ranked To Do queue holding
"Raise payment API rate limits") and checks v2.0 Launch at `--now` together with PAY's days off (Dec 25, Jan 1).
Imported 2026-12-15 as `PLTF` (blocker `PLTF-71`, queue position 1); at 2026-12-21 the check printed:
v2.0 17% (storm), 40% without the wait, Platform 40% likely in time, leaving out PAY-159 and PAY-160 → 76% (sunny).

1. Create the project (company-managed Scrum, key `PLTF`, name *Platform*) and import the CSV with the same
   field mapping as above, minus Fix Version and Blocks. Rows import in order, so the To Do order is the rank order.
2. Link **PAY-159 is blocked by PLTF-71** and remove its old link to PAY-158. With the REST API the blocker is the
   `inwardIssue`: `POST /rest/api/3/issueLink {"type":{"name":"Blocks"},"inwardIssue":{"key":"PLTF-71"},"outwardIssue":{"key":"PAY-159"}}`.
   Linking counts as an update, so do it at least 5 days before recording to keep Apple Pay's "no update" reason.
3. On PAY's Shipcast page, add the days off Dec 25 and Jan 1.
4. Nothing in PLTF may be finished before recording either.
