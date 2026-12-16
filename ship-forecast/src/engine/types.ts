// Shared data shapes for the forecast engine.
// The engine is pure TypeScript with no Forge imports, so it runs both in the
// Forge function (for Rovo/MCP actions) and in the browser (for live what-ifs).

/** Calendar day as "YYYY-MM-DD" (UTC). */
export type DayString = string;

export type StatusCategory = 'new' | 'indeterminate' | 'done';

export interface ReleaseInfo {
  id: string;
  name: string;
  /** Planned release date, if set on the Jira version. */
  releaseDate: DayString | null;
  /** Version start date, if set. Used for "added after the release started". */
  startDate: DayString | null;
  released: boolean;
}

export interface BlockerRef {
  key: string;
  done: boolean;
  /** When the "is blocked by" link was made, from the changelog; null or absent if unknown. */
  linkedAt?: string | null;
}

/** One ticket in the release, already flattened from Jira's JSON. */
export interface IssueSnapshot {
  key: string;
  summary: string;
  statusName: string;
  statusCategory: StatusCategory;
  assigneeName: string | null;
  created: string; // ISO timestamp
  updated: string; // ISO timestamp
  resolved: string | null; // ISO timestamp
  /** Issues this one "is blocked by". */
  blockedBy: BlockerRef[];
  /** Times the ticket moved from a done status back to a not-done status. */
  reopenCount: number;
  /** When this release was last added to the ticket's Fix Version, from the changelog. */
  addedToReleaseAt: string | null;
  /** When it was reopened (done back to not done), from the changelog. */
  reopenedAt?: string[];
}

/** Everything the engine needs to forecast one release. */
export interface ForecastData {
  release: ReleaseInfo;
  /** Tickets listed one by one (at least every unfinished ticket in the release). */
  issues: IssueSnapshot[];
  /** Finished tickets in the release that are NOT in `issues`, only counted (keeps big releases fast). */
  doneCount: number;
  /** Resolution timestamps of all project tickets finished in the history window. */
  historyResolved: string[];
  /** Length of the history window in calendar days. */
  historyDays: number;
  /** When the project first finished a ticket (any time, not just in the window); null if never or unknown. */
  firstResolved?: string | null;
  /** "Now", injected so results are reproducible. ISO timestamp. */
  now: string;
  /** Tickets in the release finished in the last couple of weeks, so the forecast can be rebuilt as it stood a week ago. */
  recentlyDone?: RecentDone[];
  /** The team's days off (holidays): not working days, in the future or in the pace history. */
  daysOff?: DayString[];
  /** Other teams (projects) whose tickets block work in this release, with what's needed to forecast them. */
  otherTeams?: OtherTeam[];
}

/** Another team's unfinished ticket that blocks work in the release. */
export interface OutsideBlocker {
  key: string;
  summary: string;
  statusCategory: StatusCategory;
  /** The team's To Do tickets ranked above this one; ignored once it's in progress. */
  ahead: number;
}

/** Another project, seen from a release that waits on it: its pace and its queue. */
export interface OtherTeam {
  projectKey: string;
  projectName: string;
  /** Resolution timestamps of the project's tickets finished in the history window. */
  historyResolved: string[];
  firstResolved: string | null;
  /** The project's tickets in progress right now: worked on before anything still to do. */
  inProgress: number;
  blockers: OutsideBlocker[];
}

/** A finished ticket, with just what's needed to know whether it was in the release, and open, on an earlier day. */
export interface RecentDone {
  key: string;
  created: string;
  resolved: string;
  addedToReleaseAt: string | null;
}
