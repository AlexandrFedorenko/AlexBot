/**
 * The New Year being celebrated around the given date:
 * in January it is the current year, otherwise the next one.
 */
export function getUpcomingNewYear(now: Date = new Date()): number {
  return now.getMonth() === 0 ? now.getFullYear() : now.getFullYear() + 1;
}

/**
 * Calculate time until New Year
 * Returns formatted string: "X днів, Y годин, Z хвилин"
 */
export function getDaysAndMinutesUntilNewYear(now: Date = new Date()): string {
  const nextYear = new Date(now.getFullYear() + 1, 0, 1, 0, 0, 0);
  const totalMinutes = Math.floor((nextYear.getTime() - now.getTime()) / (1000 * 60));

  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  return `${days} днів, ${hours} годин, ${minutes} хвилин`;
}
