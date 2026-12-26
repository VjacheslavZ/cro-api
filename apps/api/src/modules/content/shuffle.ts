/**
 * Shuffles an array in place with Fisher-Yates.
 * @param arr - The array to shuffle; it is modified
 * @returns The same array, for chaining
 */
export function shuffleArray<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
