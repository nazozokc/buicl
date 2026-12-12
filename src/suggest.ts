/** Suggest the closest known name for a typo, or `undefined` when unsure. */

/** Levenshtein distance, iterative and allocation-light. */
const distance = (a: string, b: string): number => {
  const previous = new Array<number>(b.length + 1);
  const current = new Array<number>(b.length + 1);

  for (let j = 0; j <= b.length; j++) previous[j] = j;

  for (let i = 1; i <= a.length; i++) {
    current[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const deletion = (previous[j] ?? 0) + 1;
      const insertion = (current[j - 1] ?? 0) + 1;
      const substitution = (previous[j - 1] ?? 0) + cost;
      current[j] = Math.min(deletion, insertion, substitution);
    }
    for (let j = 0; j <= b.length; j++) previous[j] = current[j] ?? 0;
  }

  return previous[b.length] ?? 0;
};

/**
 * Pick the candidate a typo most likely meant.
 *
 * Short inputs get a tighter threshold so a one-letter slip is still caught
 * without suggesting something unrelated.
 *
 * @param input - The name the user typed.
 * @param candidates - Names that exist.
 */
export const didYouMean = (input: string, candidates: Iterable<string>): string | undefined => {
  const limit = input.length <= 3 ? 1 : 2;
  let best: string | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (const candidate of candidates) {
    if (candidate === input) return undefined;
    const candidateDistance = distance(input, candidate);
    if (candidateDistance > limit) continue;
    if (best === undefined || candidateDistance < bestDistance) {
      best = candidate;
      bestDistance = candidateDistance;
    } else if (candidateDistance === bestDistance && candidate < best) {
      best = candidate;
    }
  }

  return best;
};
