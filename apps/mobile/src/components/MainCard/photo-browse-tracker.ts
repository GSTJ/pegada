/**
 * Reports each photo index of one card the first time it is shown, and never
 * again.
 *
 * Tapping back and forth between two photos is one person making up their mind,
 * not eight events, so the funnel question ("how deep do people look?") needs
 * each index counted once per card. One tracker per card instance: a new card
 * is a new tracker, so the same index on the next dog counts again.
 *
 * The starting index is marked as seen without reporting, because showing the
 * first photo is not browsing. A profile opened on photo 3 starts from 3.
 */
export const createPhotoBrowseTracker = (
  startIndex: number,
  onBrowsed: (index: number) => void,
) => {
  const seen = new Set<number>([startIndex]);

  return (index: number) => {
    if (seen.has(index)) return;

    seen.add(index);
    onBrowsed(index);
  };
};
