/** Today's local calendar day, as noon UTC, so the engine's UTC day matches the viewer's. */
export function localNoon(): string {
  const d = new Date();
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return `${day}T12:00:00.000Z`;
}
