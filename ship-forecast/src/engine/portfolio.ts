// The portfolio weather map: several projects' next releases side by side, and
// the storm fronts between them (one team's release waiting on another team's ticket).
import type { Forecast } from './forecast';
import type { ReleaseInfo } from './types';

export interface PortfolioRelease {
  projectKey: string;
  projectName: string;
  release: ReleaseInfo;
  forecast: Forecast;
}

/** A front between two teams: `to`'s release waits on `blocker`, a ticket of project `from`. */
export interface PortfolioLink {
  /** The blocking project's key; it may have no release on the map. */
  from: string;
  /** The waiting project's key. */
  to: string;
  blocker: string;
  /** Chance (0–1) `from` finishes the blocker in time; null when the waiting release has no due date. */
  chanceInTime: number | null;
}

/** One link per storm front that crosses projects. */
export function portfolioLinks(items: PortfolioRelease[]): PortfolioLink[] {
  return items.flatMap((item) =>
    item.forecast.fronts
      .filter((f) => f.projectKey !== item.projectKey)
      .map((f) => ({ from: f.projectKey, to: item.projectKey, blocker: f.key, chanceInTime: f.chanceInTime })),
  );
}
