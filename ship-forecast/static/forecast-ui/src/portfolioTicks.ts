/** Room the "Today" label needs, in map units, before a week label may sit beside it. */
export const TODAY_LABEL_GAP = 44;

/** Whether a week tick keeps its date label: not when it would run into the "Today" label. */
export function showsTickLabel(tickX: number, todayX: number): boolean {
  return Math.abs(tickX - todayX) >= TODAY_LABEL_GAP;
}
