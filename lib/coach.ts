// "Coach the take": turns one take into simple, specific feedback.
// Pace (words per minute), filler words, eye contact with the lens, and which
// lines to redo. Pure functions so it can be tested without a phone.

import type { EditPlan, Word } from "./align";
import type { ScriptLine } from "./script";
import { normWord } from "./script";

/** One reading of where the speaker was looking, taken while recording. */
export interface GazeSample {
  t: number; // seconds from the start of the take
  face: boolean; // a face was found
  off: boolean; // looking away from the lens marker
}

export type Reason = "not-heard" | "stumbled" | "too-fast" | "too-slow" | "filler" | "looked-away";

export interface LineCoach {
  lineId: number;
  wpm: number | null;
  fillers: string[];
  eyeContact: number | null; // 0..1 share of the line spent looking at the lens
  reasons: Reason[];
}

export interface CoachReport {
  wpm: number | null;
  pace: "too-slow" | "good" | "too-fast" | null;
  fillersInVideo: number;
  fillersInTake: number;
  fillerWords: Record<string, number>;
  eyeContact: number | null; // 0..1, null if we couldn't track the face
  retakes: number;
  lines: LineCoach[];
  redo: number[]; // line ids worth recording again, in order
}

// Comfortable range for short social videos. Faster than ~170 reads rushed.
export const PACE_MIN = 125;
export const PACE_MAX = 170;
const LINE_FAST = 190;
const LINE_SLOW = 100;
const STUMBLE_SCORE = 0.86;
const LINE_EYE_MIN = 0.7;

const FILLERS = new Set(["um", "umm", "ummm", "uh", "uhh", "uhm", "er", "erm", "ah", "ahh", "hmm", "mm", "mmm"]);

export function isFiller(word: string): boolean {
  return FILLERS.has(normWord(word));
}

function paceOf(wpm: number | null): CoachReport["pace"] {
  if (wpm === null) return null;
  return wpm < PACE_MIN ? "too-slow" : wpm > PACE_MAX ? "too-fast" : "good";
}

function eyeIn(samples: GazeSample[], ranges: { start: number; end: number }[]): number | null {
  const inside = samples.filter((s) => s.face && ranges.some((r) => s.t >= r.start && s.t <= r.end));
  if (inside.length < 3) return null;
  return inside.filter((s) => !s.off).length / inside.length;
}

export function coachTake(lines: ScriptLine[], words: Word[], plan: EditPlan, gaze: GazeSample[] = []): CoachReport {
  const fillerWords: Record<string, number> = {};
  words.forEach((w) => {
    if (isFiller(w.word)) {
      const k = normWord(w.word);
      fillerWords[k] = (fillerWords[k] ?? 0) + 1;
    }
  });
  const fillersInTake = Object.values(fillerWords).reduce((a, b) => a + b, 0);

  // Only track the eyes if we saw a face for most of the take.
  const faceShare = gaze.length ? gaze.filter((g) => g.face).length / gaze.length : 0;
  const useGaze = gaze.length >= 10 && faceShare >= 0.5;

  let spokenWords = 0;
  let spokenSecs = 0;
  let fillersInVideo = 0;

  const lineReports: LineCoach[] = plan.lines.map((r) => {
    const line = lines[r.lineId];
    if (r.status !== "kept" || !r.chosen) {
      // never read cleanly (pass the plan from before any manual cuts)
      const reasons: Reason[] = r.attempts > 0 ? ["stumbled"] : ["not-heard"];
      return { lineId: r.lineId, wpm: null, fillers: [], eyeContact: null, reasons };
    }
    const c = r.chosen;
    const first = words[c.s];
    const last = words[c.e];
    const secs = Math.max(0.3, last.end - first.start);
    const n = line.norm.length;
    // a single word can't give a fair pace reading
    const wpm = n >= 3 ? Math.round((n / secs) * 60) : null;
    if (wpm !== null) { spokenWords += n; spokenSecs += secs; }

    const segs = plan.segments.filter((s) => s.lineId === r.lineId);
    const fillers = words
      .filter((w) => isFiller(w.word) && segs.some((s) => w.start >= s.start && w.end <= s.end))
      .map((w) => normWord(w.word));
    fillersInVideo += fillers.length;
    const eyeContact = useGaze ? eyeIn(gaze, segs) : null;

    const reasons: Reason[] = [];
    if (c.score < STUMBLE_SCORE) reasons.push("stumbled");
    if (wpm !== null && wpm > LINE_FAST) reasons.push("too-fast");
    if (wpm !== null && wpm < LINE_SLOW) reasons.push("too-slow");
    if (fillers.length) reasons.push("filler");
    if (eyeContact !== null && eyeContact < LINE_EYE_MIN) reasons.push("looked-away");
    return { lineId: r.lineId, wpm, fillers, eyeContact, reasons };
  });

  const wpm = spokenSecs > 0 ? Math.round((spokenWords / spokenSecs) * 60) : null;
  const keptRanges = plan.segments;
  return {
    wpm,
    pace: paceOf(wpm),
    fillersInVideo,
    fillersInTake,
    fillerWords,
    eyeContact: useGaze ? eyeIn(gaze, keptRanges) : null,
    retakes: plan.lines.reduce((a, l) => a + Math.max(0, l.attempts - 1), 0),
    lines: lineReports,
    redo: lineReports.filter((l) => l.reasons.length).map((l) => l.lineId),
  };
}

export const REASON_TEXT: Record<Reason, string> = {
  "not-heard": "not heard",
  stumbled: "a word slipped",
  "too-fast": "rushed",
  "too-slow": "dragged",
  filler: "um or uh left in",
  "looked-away": "looked away from the lens",
};

/** Plain tip used when the AI note isn't available. */
export function fallbackNote(r: CoachReport): string {
  const tips: string[] = [];
  if (r.pace === "too-fast") tips.push("Slow down a touch and let each line land before the next.");
  if (r.pace === "too-slow") tips.push("Pick up the pace a little so it feels like a chat, not a reading.");
  if (r.fillersInVideo > 0) tips.push("When you lose your place, pause in silence instead of saying um. Telepro cuts silence for you.");
  if (r.eyeContact !== null && r.eyeContact < 0.8) tips.push("Keep your eyes on the yellow dot, and only glance down at the words.");
  if (!tips.length) return "Nice take. Good pace and clean delivery, so it's ready to post.";
  return tips.slice(0, 2).join(" ");
}

/** The numbers sent to the AI coach: small, and no raw transcript. */
export function summaryForAI(r: CoachReport, lines: ScriptLine[]) {
  return {
    wordsPerMinute: r.wpm,
    pace: r.pace,
    fillersLeftInVideo: r.fillersInVideo,
    fillersSaidInTake: r.fillersInTake,
    fillerWords: r.fillerWords,
    eyeContactPercent: r.eyeContact === null ? "not tracked" : Math.round(r.eyeContact * 100),
    retakesCut: r.retakes,
    linesToRedo: r.lines
      .filter((l) => l.reasons.length)
      .map((l) => ({ line: lines[l.lineId].text, issues: l.reasons.map((x) => REASON_TEXT[x]), wpm: l.wpm })),
  };
}
