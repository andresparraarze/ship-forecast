# Hackathon context (for whoever picks this up next)

Shipcast is an entry in **Atlassian Codegeist 2026** ("Build with context. Ship with confidence."), on Devpost:
https://codegeist2026.devpost.com/

- **Deadline:** Tuesday, December 22, 2026, 12:00 PM Pacific. After that the submission is locked.
- **Category:** Apps for Software Teams. Bonus prizes to list if the form allows: Best Rovo agent, Best app with
  Atlassian MCP.
- **Rule that matters most:** the app must be built on Forge after Oct 27, 2026 and integrate with at least one
  Atlassian product. Shipcast was created with `forge create` on Dec 14, 2026 and runs entirely on Forge.

## Submission checklist (from Devpost's email of Dec 15)

- App built on Forge, integrating at least one Atlassian product or platform capability.
- Demo video under five minutes, **public on YouTube**, showing the app working.
- Installation link that works, with testing instructions for every configuration step and integration.
- App ID from the Developer Console.
- Description of the features and how the app meets the main technology requirement.
- Category selected with a short explanation, plus any bonus prize.
- If building on an existing app, what changed during the submission period (not the case: new app).
- Teammates accepted (solo entry).
- Every required field: project start date, the Forge feedback and AI tools questions, the survey questions and
  the eligibility checkboxes.

Note: the "Open Agentic Web Challenge" emails (Jan 11 deadline, `check_site.mjs`) are a different hackathon and
don't apply here.

## What Shipcast is

A weather forecast for a Jira release: the chance it ships by its due date (sunny, cloudy or storm), the likely
finish dates, the reasons ticket by ticket, a live what-if, and a plan to make the date safe. Full feature list,
install steps and how the forecast works: [README.md](README.md). Code and developer notes: `ship-forecast/`
(see `ship-forecast/AGENTS.md`).

Surfaces: a Jira project page (tab), a ticket panel, a portfolio weather map (Apps menu), a dashboard gadget, a
Confluence macro and report, a Rovo agent (Release Forecaster) and seven tools over Atlassian's MCP server.

## Key facts

- **App ID:** `f9c99c3f-2b4f-4b2f-8685-6a1cf4e97d09`
- **Installation link:** step 1 of [README.md](README.md#install-about-5-minutes) (Jira and Confluence).
- **Environments:** production `dea3e828-d1ef-4520-9ef0-375328c02c3d` (what every site runs, including the demo
  site since Dec 20); development `f145ad4d-497f-4325-aaac-f24cf7bbfb89` (installed nowhere).
- **Public identity:** vendor CasaYa, contact casaya.apps@proton.me. Keep personal emails out of public files.
- **Tests:** `cd ship-forecast && npm test` (202 passing on Dec 20).

## State on Dec 20 (ready to record)

- Production is deployed and installed on the demo site (Jira and Confluence) and on an empty test site, which was
  used to check what judges see. "Expose tools to MCP-compatible apps" is on for the demo site.
- Demo site projects: **Payments (PAY)** for the video, **Platform Development (PLTF)** as the other team, and
  **Payments Test (PAYT)**, a copy of PAY for rehearsing.
- PAY's release **v2.0 Launch** (due Thu Dec 24) shows a **17% storm**. Platform has a 40% chance on PLTF-71; leaving
  out PAY-159 and PAY-160 makes it **76% sunny**. Days off (Dec 25, Jan 1) are set.
- The demo site has a private dashboard "Shipcast demo" with the gadget and an unpublished Confluence draft
  "Release status" with the macro, both on PAY.
- The Claude connector was set up against the development install. After the Dec 20 switch to production it should
  be checked in Claude's settings (still connects, lists 7 tools) and renamed to "Shipcast".

## While recording

- Post the PLTF-71 comment only once, in the take you keep.
- Run the Rovo "make it safe" step on PAY only once, since it really moves the tickets.
- Rehearse on Payments Test (PAYT).
- Don't finish any PAY or PLTF ticket before you're done.

## Demo data rules (until the video is recorded)

- Don't finish any ticket in PAY or PLTF: the numbers would shift.
- Don't edit PAY-159 or PAY-160.
- **Tell Platform** posts a real comment on PLTF-71: post it once, in the take that's kept.
- The Rovo "make it safe" flow really moves PAY-159 and PAY-160 to v2.1: run it on PAY once, after the other
  parts are recorded. Rehearse anything on PAYT.
- The sample team and sample portfolio never write to Jira.
- The portfolio page takes about 25 seconds to load; open it before recording that part.

## Working rules

- Never handle API tokens or passwords; the person runs `forge login` and any sign-in themselves.
- Production deploys: `cd ship-forecast && npm run build:ui && npx forge deploy --non-interactive -e production`.
  No new permission scopes without asking.
- The person records the video, posts it, and submits on Devpost themselves.
