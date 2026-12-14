// Voice-follow: work out where in the script the speaker is from the last few
// words the browser's speech recogniser heard.

import { wordSim } from "./align";

/**
 * @param script flattened normalised script words
 * @param pos index of the next word to be read
 * @param heard normalised words heard recently (latest last)
 * @returns new position (index of next word to read)
 */
export function follow(script: string[], pos: number, heard: string[]): number {
  const tail = heard.slice(-4);
  if (tail.length < 2) return pos;
  const from = Math.max(0, pos - 15); // allow jumping back for a retake
  const to = Math.min(script.length, pos + 25);
  let bestEnd = -1;
  let bestScore = 0;
  for (let end = from; end < to; end++) {
    let score = 0;
    for (let k = 0; k < tail.length; k++) {
      const si = end - (tail.length - 1) + k;
      if (si >= 0) score += wordSim(script[si], tail[k]) > 0 ? 1 : 0;
    }
    // prefer matches nearest the current position on ties
    if (score > bestScore || (score === bestScore && score > 0 && Math.abs(end - pos) < Math.abs(bestEnd - pos))) {
      bestScore = score;
      bestEnd = end;
    }
  }
  const needed = Math.min(tail.length, Math.max(2, tail.length - 1));
  return bestScore >= needed ? bestEnd + 1 : pos;
}
