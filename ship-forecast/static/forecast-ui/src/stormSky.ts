// The 3D storm's background, from calm to full storm. Shared with the sky so it can
// paint the right colour while three.js is still loading.
export const STORM_SKY_COLORS = { calm: '#2f6fae', storm: '#121826' };

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

export function stormSky(darkness: number): string {
  const [a, b] = [rgb(STORM_SKY_COLORS.calm), rgb(STORM_SKY_COLORS.storm)];
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * darkness)).join(', ')})`;
}
