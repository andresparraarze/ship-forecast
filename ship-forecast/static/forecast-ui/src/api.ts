// Typed wrapper around Forge's invoke(). We never request metadata, so the
// resolver's return value comes back as the plain body.
import { invoke } from '@forge/bridge';
import type { ForecastData, ReleaseInfo } from '@engine/types';

export interface ReleasesResponse {
  projectKey: string;
  releases: ReleaseInfo[];
}

async function call<T>(key: string, payload?: Record<string, unknown>): Promise<T> {
  return (await invoke(key, payload)) as T;
}

export const fetchReleases = () => call<ReleasesResponse>('getReleases');
export const fetchForecastData = (versionId: string) => call<ForecastData>('getForecastData', { versionId });
