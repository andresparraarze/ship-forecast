// Maps a chance of shipping on time to the weather the UI shows.
export type Weather = 'sunny' | 'cloudy' | 'storm';

/** At or above this chance the forecast is sunny. */
export const SUNNY = 0.75;
/** At or above this chance (and below SUNNY) it is cloudy; below, a storm. */
export const CLOUDY = 0.5;

export function weatherFor(chance: number): Weather {
  if (chance >= SUNNY) return 'sunny';
  if (chance >= CLOUDY) return 'cloudy';
  return 'storm';
}
