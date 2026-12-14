// Turns a pasted script into the lines Telepro reads, matches and captions.

export interface ScriptLine {
  id: number;
  text: string; // as written, for captions and the prompter
  display: string[]; // words as written (with punctuation)
  norm: string[]; // normalised words, same length as display, for matching
}

const NUMBER_WORDS: Record<string, string> = {
  "0": "zero", "1": "one", "2": "two", "3": "three", "4": "four", "5": "five",
  "6": "six", "7": "seven", "8": "eight", "9": "nine", "10": "ten",
  "11": "eleven", "12": "twelve", "15": "fifteen", "20": "twenty",
  "30": "thirty", "50": "fifty", "100": "hundred",
};

export function normWord(w: string): string {
  const s = w
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9%$]/g, "");
  return NUMBER_WORDS[s] ?? s;
}

/** Normalise free text into match tokens (used for transcripts too). */
export function tokenize(text: string): string[] {
  return text.split(/\s+/).map(normWord).filter(Boolean);
}

export function splitScript(raw: string): ScriptLine[] {
  const lines: ScriptLine[] = [];
  const paragraphs = raw
    .replace(/\r/g, "")
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
  for (const p of paragraphs) {
    const sentences = p.split(/(?<=[.!?…])\s+/).map((s) => s.trim()).filter(Boolean);
    for (const s of sentences) {
      const display: string[] = [];
      const norm: string[] = [];
      for (const w of s.split(/\s+/)) {
        const n = normWord(w);
        if (!n) continue; // drop stray punctuation like "-"
        display.push(w);
        norm.push(n);
      }
      if (norm.length) lines.push({ id: lines.length, text: s, display, norm });
    }
  }
  return lines;
}
