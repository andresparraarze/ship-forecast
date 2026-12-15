// Maps a chance of shipping on time to the weather the UI shows.
export type Weather = 'sunny' | 'cloudy' | 'storm';

export function weatherFor(chance: number): Weather {
  if (chance >= 0.75) return 'sunny';
  if (chance >= 0.5) return 'cloudy';
  return 'storm';
}
