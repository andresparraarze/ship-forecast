# Ship Forecast privacy policy

Last updated: December 15, 2026

Ship Forecast is an Atlassian Forge app for Jira Cloud, published by CasaYa.

## What it reads
When you open the Ship Forecast page or ticket panel, or ask the Release Forecaster agent or an MCP client to use one of
its tools, the app reads from your Jira site: releases (fix versions), tickets in those releases (summary, status,
assignee name, dates, links, change history) and when the project's tickets were finished. It reads as the person
asking, so it only sees what they can see.

## What it stores
Nothing. Every forecast is computed when it is requested and then discarded. The app has no database and no storage,
and writes no logs containing your data beyond Atlassian's standard Forge function logs.

## What it changes
Only when a person explicitly confirms it, the `move_tickets_to_release` tool moves the named tickets from one release
to another (their Fix versions field). Nothing else in Jira is ever changed.

When a person clicks *Share to Confluence* and picks a space, the app creates one new Confluence page there, as that
person, holding a snapshot of the forecast. It never edits or deletes existing pages.

## Where data goes
Nowhere outside Atlassian. The app runs entirely on Atlassian Forge and makes no calls to other services. Answers given
to Rovo or to an MCP client are returned through Atlassian's platform to the person who asked.

## Contact
Questions: contact CasaYa at casaya.apps@proton.me.
