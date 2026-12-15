# Demo data: Payments team

`generate.ts` writes a CSV for Jira's admin CSV importer and checks it against the real engine.

```
npx tsx seed/generate.ts --today <import day> --now <recording day> --calibrate
```

`--calibrate` picks the seed whose **v2.0 Launch** forecast at `--now` is closest to 41% before, and 83% after, cutting the top two risks. It prints the seed: pass it back with `--seed` to regenerate the same file.

## Import steps (tested 2026-12-14 on a Codegeist dev site, your-site.atlassian.net)
1. Create a **company-managed Scrum** space (To Do / In Progress / Done) with the key you want (final: `PAY`).
2. Settings → System → **External system import** → CSV (`/secure/admin/ExternalImport1.jspa`). Upload the CSV.
3. Setup: pick the project, date format `yyyy-MM-dd HH:mm`.
4. Fields: Assignee→Assignee (tick *Map field value*), Blocks→Link "Blocks", Created→Date Created,
   Fix Version→Fix versions, Issue Id→Work item Id, Issue Type→Work type, Labels→Labels,
   Resolution→Resolution, Resolved→Date Resolved, Status→Status, Summary→Summary, Updated→Date Modified.
5. Values: map each assignee name to that user's **account ID** (look up with
   `/rest/api/3/user/search?query=<name>`), so the importer never creates users.
   Statuses map 1:1. Then Begin Import (~2 minutes for 167 tickets).
6. Set release dates (Releases page, or `PUT /rest/api/3/version/{id}`):
   v1.8 2026-09-21 → 2026-10-30 released · v1.9 2026-11-02 → 2026-11-27 released ·
   v2.0 Launch 2026-11-30 → 2026-12-24 · v2.1 2026-12-28 → 2027-01-22.
7. Open the app's tab: it is usually already there (under **More** if the bar is full); if not, **+ → Apps → Shipcast → Add to navigation**.
   (Judges need this step too. Put it in the install instructions.)
8. By hand, so the changelog records them:
   - Add **v2.0 Launch** to the ticket labelled `add-to-v2.0-after-import` (Instalments). This gives "added after the release started".
   - Move **Split payments** to Done and back to To Do. This gives "reopened".

## What the importer keeps and what it doesn't
- Kept: **Created**, **Resolved**, status, resolution, fix versions, assignees (via account IDs) and **Blocks links in the right
  direction** ("PAY-154 is blocked by PAY-153"). Keys follow row order (Issue Id 1 → KEY-1) in a fresh project.
- **Not kept: Updated.** Every ticket gets the import time. So "no update for N days" comes from real
  time passing after the import. To show it in the video, import **about a week before recording**, then shortly before
  recording touch the normal open tickets (for example, a bulk edit), leaving Apple Pay and Split payments untouched.
- Dates are read in the importing user's time zone. That doesn't matter at day granularity.
- Nothing may be finished in the demo project between import and recording; the calibration assumes no new work.
