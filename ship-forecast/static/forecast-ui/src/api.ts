// Typed wrapper around Forge's invoke(). We never request metadata, so the
// resolver's return value comes back as the plain body.
import { invoke } from '@forge/bridge';
import type { TrackRecordData } from '@engine/replay';
import type { ForecastData, RecentDone, ReleaseInfo } from '@engine/types';

export interface ReleasesResponse {
  projectKey: string;
  releases: ReleaseInfo[];
}

async function call<T>(key: string, payload?: Record<string, unknown>): Promise<T> {
  return (await invoke(key, payload)) as T;
}

export const fetchReleases = () => call<ReleasesResponse>('getReleases');
export const fetchForecastData = (versionId: string) => call<ForecastData>('getForecastData', { versionId });
export interface TimelineResponse {
  done: RecentDone[];
  historyResolved: string[];
  historyDays: number;
}
export const fetchTimeline = (versionId: string) => call<TimelineResponse>('getTimeline', { versionId });
export const fetchTrackRecord = () => call<TrackRecordData>('getTrackRecord');
export const saveDaysOff = (days: string[]) =>
  call<{ ok: true; days: string[] } | { ok: false; message: string }>('setDaysOff', { days });

export interface IssueImpactResponse {
  issueKey: string;
  /** The forecast inputs of the ticket's release; null when it is in no open release. */
  data: ForecastData | null;
  /** True when the release is the one of the tickets this ticket blocks. */
  viaBlocked: boolean;
}
export const fetchIssueImpact = () => call<IssueImpactResponse>('getIssueImpact');

export interface ReportSpacesResponse {
  /** False when Shipcast hasn't been added to Confluence on this site. */
  available: boolean;
  spaces: { id: string; key: string; name: string }[];
}
export const fetchReportSpaces = () => call<ReportSpacesResponse>('getReportSpaces');
export const createReport = (versionId: string, spaceId: string) =>
  call<{ id: string; title: string; url: string }>('createReport', { versionId, spaceId });

export type NoticePreview = { ok: true; key: string; text: string } | { ok: false; message: string };
export const previewNotice = (versionId: string, blockerKey: string) => call<NoticePreview>('previewNotice', { versionId, blockerKey });
export const notifyBlocker = (versionId: string, blockerKey: string) =>
  call<{ ok: true; key: string; url: string | null } | { ok: false; message: string }>('notifyBlocker', { versionId, blockerKey });

export interface PortfolioResponse {
  releases: { projectKey: string; projectName: string; release: ReleaseInfo }[];
}
export const fetchPortfolio = () => call<PortfolioResponse>('getPortfolio');
export const fetchForecastDataFor = (projectKey: string, versionId: string) =>
  call<ForecastData>('getForecastData', { projectKey, versionId });
export const fetchReleasesFor = (projectKey: string) => call<ReleasesResponse>('getReleasesFor', { projectKey });
