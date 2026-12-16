# Shipcast privacy policy

Last updated: December 16, 2026

Shipcast is an Atlassian Forge app for Jira Cloud, published by CasaYa.

## What it reads
When you open the Shipcast page, ticket panel, portfolio page, dashboard gadget or Confluence macro, or ask the Release Forecaster agent or an MCP client to use one of
its tools, the app reads from your Jira site: releases (fix versions), tickets in those releases (summary, status,
assignee name, dates, links, change history) and when the project's tickets were finished. It reads as the person
asking, so it only sees what they can see.

## What it stores
Nothing of its own. Every forecast is computed when it is requested and then discarded. The app has no database and
no storage, and writes no logs containing your data beyond Atlassian's standard Forge function logs. The one setting,
the days a project won't work (like holidays), is saved in your Jira site as a property of that project, where Jira's
own permissions apply: only project admins can change it.

## What it changes
When a project admin adds or removes days off on the Shipcast page, the app saves that list on the project (see above).

Only when a person explicitly confirms it, the `move_tickets_to_release` tool moves the named tickets from one release
to another (their Fix versions field).

Only when a person confirms it, *Tell {team}* on the page (or the `tell_blocking_team` tool) posts one comment on
another team's ticket that the release is waiting on. From the page it is posted as that person. From an MCP client
that hasn't been given per-user consent it is posted by the Shipcast app, and only after Jira confirms that person
may comment on that ticket. Shown word for word before it is posted,
it says which release is waiting, that team's chance of finishing in time, and what the wait costs. Nothing else in
Jira is ever changed.

When a person clicks *Share to Confluence* and picks a space, the app creates one new Confluence page there, as that
person, holding a snapshot of the forecast. It never edits or deletes existing pages.

## Where data goes
Nowhere outside Atlassian. The app runs entirely on Atlassian Forge and makes no calls to other services. Answers given
to Rovo or to an MCP client are returned through Atlassian's platform to the person who asked.

## Contact
Questions: contact CasaYa at casaya.apps@proton.me.
