// Monte Carlo simulation of when the remaining tickets get finished.
// Each run replays random past days (or an assumed pace) until the work is done.
import type { Rng } from './rng';

/** Returns a per-day sampler for one simulated run. */
export type SamplerFactory = (rng: Rng) => () => number;

/** Each simulated day draws a random real day from the team's history. */
export function historySampler(samples: number[]): SamplerFactory {
  return (rng) => () => samples[Math.floor(rng() * samples.length)];
}

/**
 * Thin-history fallback: each run picks a pace between 50% and 150% of the
 * estimated rate, then draws daily output from a Poisson distribution.
 */
export function estimateSampler(ratePerDay: number): SamplerFactory {
  return (rng) => {
    const lambda = ratePerDay * (0.5 + rng());
    const limit = Math.exp(-lambda);
    return () => {
      // Knuth's Poisson sampler; fine for the small rates we deal with.
      let k = 0;
      let p = rng();
      while (p > limit) {
        k++;
        p *= rng();
      }
      return k;
    };
  };
}

export interface SimulationInput {
  remaining: number;
  runs: number;
  rng: Rng;
  makeSampler: SamplerFactory;
  /** Give up after this many working days (≈ one year). */
  maxDays?: number;
}

/**
 * For each run, the working-day index (0 = first day) on which the last
 * remaining ticket is finished, or Infinity if it never finishes within maxDays.
 */
export function simulateFinish({ remaining, runs, rng, makeSampler, maxDays = 260 }: SimulationInput): number[] {
  const out = new Array<number>(runs);
  for (let r = 0; r < runs; r++) {
    if (remaining <= 0) {
      out[r] = 0;
      continue;
    }
    const next = makeSampler(rng);
    let done = 0;
    let day = 0;
    for (; day < maxDays; day++) {
      done += next();
      if (done >= remaining) break;
    }
    out[r] = day < maxDays ? day : Infinity;
  }
  return out;
}
