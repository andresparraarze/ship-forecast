// The 3D storm's model: where each open ticket swirls and how wild the storm is.
// Pure and deterministic (positions come from a hash of the ticket key), so the
// browser only has to draw it, and a ticket stays in its place between renders.
import type { Forecast } from './forecast';
import { mulberry32 } from './rng';
import type { IssueSnapshot } from './types';
import { SUNNY } from './weather';

export type ParticleKind = 'calm' | 'risky' | 'blocked';

export interface StormParticle {
  key: string;
  summary: string;
  kind: ParticleKind;
  /** Distance from the eye, 0–1 (riskier tickets sit closer in). */
  radius: number;
  /** Height in the storm, −1 to 1. */
  height: number;
  /** Starting angle, radians. */
  phase: number;
}

export interface StormModel {
  particles: StormParticle[];
  /** 0 = calm (sunny forecast) to 1 = full storm. */
  intensity: number;
  /** Turns per ~10 seconds at the rim; inner tickets go faster. */
  spin: number;
  /** How dark the storm is, 0–1. */
  darkness: number;
}

/** Radius bands, from the eye outward, by how worrying a ticket is. */
const BANDS: Record<ParticleKind, [number, number]> = {
  blocked: [0.12, 0.4],
  risky: [0.25, 0.7],
  calm: [0.4, 1],
};

/** FNV-1a: a stable 32-bit number from a ticket key. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function stormModel(issues: IssueSnapshot[], f: Forecast): StormModel {
  const excluded = new Set(f.excluded);
  const risky = new Set(f.risks.map((r) => r.key));

  const particles = issues
    .filter((i) => i.statusCategory !== 'done' && !excluded.has(i.key))
    .map((i): StormParticle => {
      const kind: ParticleKind = i.blockedBy.some((b) => !b.done) ? 'blocked' : risky.has(i.key) ? 'risky' : 'calm';
      const rng = mulberry32(hash(i.key));
      const [lo, hi] = BANDS[kind];
      // sqrt spreads tickets evenly over the disc instead of bunching them at the eye.
      const radius = lo + (hi - lo) * Math.sqrt(rng());
      // A flattened storm: thicker toward the rim, like a hurricane's cloud deck.
      const height = (rng() * 2 - 1) * (0.25 + 0.5 * radius);
      return { key: i.key, summary: i.summary, kind, radius, height, phase: rng() * Math.PI * 2 };
    });

  // No due date: no chance to judge by, so a middling storm.
  const chance = f.remaining === 0 ? 1 : f.chanceByDue ?? SUNNY / 2;
  const intensity = Math.min(1, Math.max(0, (SUNNY - chance) / SUNNY));
  return { particles, intensity, spin: 0.15 + 0.85 * intensity, darkness: intensity };
}
