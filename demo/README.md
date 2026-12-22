# Demo teams: one file, no setup

[`shipcast-demo.json`](shipcast-demo.json) adds two made-up teams to your Jira site, so you can try everything in
Shipcast on real tickets, including the Rovo agent, the portfolio map and the MCP tools. All dates are relative to the
day you import it, so it works on any day.

1. **Download the file.** Open [`shipcast-demo.json`](shipcast-demo.json) and click **Download raw file** (the arrow at
   the top right of the file).
2. **Import it.** In Jira, open the settings menu (the gear) → **System** → **External system import** → **JSON**, or go to
   `https://<your-site>.atlassian.net/secure/admin/ExternalImport1.jspa`. Choose the file and click **Begin Import**.
   There is nothing to map. It takes about five minutes.
3. **Open Shipcast.** Go to the new **Demo Payments** space and open **More** → **Shipcast** in the tab bar.

If the page looks incomplete straight after the import, wait a minute and reload: Jira is still indexing the new tickets.

You need to be a Jira admin of the site. The import creates two new spaces (keys `SCPAY` and `SCPLT`) and no users, and
doesn't touch anything else. Import it once per site.

## What to try

| Do this | You should see |
|---|---|
| Open **Demo Payments** → **More** → **Shipcast** | **v2.0 Launch**, due in two weeks: a storm, somewhere between 15% and 40% depending on the day you import |
| Read the **storm front** | Apple Pay is waiting on Demo Platform's ticket. Without that wait, the release would be close to 90% |
| Click **How we got here** | The forecast replayed day by day, and what moved it |
| Click **Try it** under the sky | The sky turns sunny without Apple Pay. Nothing changes in Jira |
| Scroll to **Track record** | How the forecast would have called v1.8 and v1.9 from two weeks out |
| **Ask Rovo** → **Release Forecaster** → "Make our due date safe for v2.0 Launch in SCPAY" | It names the ticket to move to v2.1 and asks first. Say yes and it moves it |
| **Apps** → **Shipcast portfolio** | Both teams on one map, with the storm front between them |

Exact numbers depend on the weekday you import, and the chance drops a little each day because nobody on the demo teams
finishes anything after the import. Every ticket says "nobody is assigned" because the import doesn't create users.

To remove the demo, delete the two spaces (**Spaces** → **…** → **Move to trash**).

The file is written by [`ship-forecast/seed/demo.ts`](../ship-forecast/seed/demo.ts), and a test checks the story on
every weekday.
