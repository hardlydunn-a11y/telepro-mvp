// Script-aware auto-edit: match a single long take against the script, line by
// line, keep the last clean read of each line and drop fluffs and retakes.

import type { ScriptLine } from "./script";
import { normWord } from "./script";

export interface Word {
  word: string;
  start: number; // seconds
  end: number;
}

export interface Candidate {
  lineId: number;
  s: number; // first transcript word index in the window
  e: number; // last transcript word index in the window
  score: number; // 0..1, 1 = word-perfect
  /** script word index -> transcript word index (or -1 if missed) */
  map: number[];
}

export interface LineResult {
  lineId: number;
  status: "kept" | "missing";
  attempts: number; // how many reads of this line we heard
  chosen?: Candidate;
  score?: number;
}

export interface Segment {
  lineId: number;
  start: number;
  end: number;
}

export interface EditPlan {
  lines: LineResult[];
  segments: Segment[];
  sourceDuration: number;
  outputDuration: number;
}

export const CLEAN_THRESHOLD = 0.72;
const LEAD_PAD = 0.12; // seconds kept before the first word
const TAIL_PAD = 0.22; // seconds kept after the last word
const MAX_GAP = 0.7; // pauses longer than this inside a line get trimmed
const KEEP_GAP = 0.3; // ...down to this

function lev(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

/** 1 = same word, 0 = different. Forgives small STT spelling slips. */
export function wordSim(a: string, b: string): number {
  if (a === b) return 1;
  if (!a || !b) return 0;
  const longest = Math.max(a.length, b.length);
  if (longest < 4) return 0;
  const r = 1 - lev(a, b) / longest;
  return r >= 0.75 ? r : 0;
}

/**
 * Align the script line against transcript words starting exactly at `s`,
 * letting it end wherever fits best. Classic edit-distance DP.
 */
function alignAt(line: string[], t: string[], s: number): Candidate | null {
  const n = line.length;
  const maxLen = Math.min(t.length - s, Math.ceil(n * 1.6) + 2);
  if (maxLen <= 0) return null;
  // cost[i][j]: script words 0..i-1 against transcript s..s+j-1
  const cost: number[][] = [];
  const back: number[][] = []; // 0 diag, 1 skip script word, 2 extra transcript word, 3 two-word join
  for (let i = 0; i <= n; i++) {
    cost.push(new Array(maxLen + 1).fill(0));
    back.push(new Array(maxLen + 1).fill(0));
  }
  for (let i = 1; i <= n; i++) { cost[i][0] = i; back[i][0] = 1; }
  for (let j = 1; j <= maxLen; j++) { cost[0][j] = j; back[0][j] = 2; }
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= maxLen; j++) {
      const sim = wordSim(line[i - 1], t[s + j - 1]);
      const diag = cost[i - 1][j - 1] + (1 - sim);
      const del = cost[i - 1][j] + 1;
      const ins = cost[i][j - 1] + 1;
      // STT sometimes splits one word in two ("north side" for "Northside")
      const joined = j >= 2 ? wordSim(line[i - 1], t[s + j - 2] + t[s + j - 1]) : 0;
      const join = joined > 0 ? cost[i - 1][j - 2] + (1 - joined) : Infinity;
      if (diag <= del && diag <= ins && diag <= join) { cost[i][j] = diag; back[i][j] = 0; }
      else if (join <= del && join <= ins) { cost[i][j] = join; back[i][j] = 3; }
      else if (del <= ins) { cost[i][j] = del; back[i][j] = 1; }
      else { cost[i][j] = ins; back[i][j] = 2; }
    }
  }
  let bestJ = 1;
  for (let j = 1; j <= maxLen; j++) if (cost[n][j] < cost[n][bestJ]) bestJ = j;
  const map = new Array(n).fill(-1);
  let i = n, j = bestJ;
  while (i > 0 && j > 0) {
    const b = back[i][j];
    if (b === 0) {
      if (wordSim(line[i - 1], t[s + j - 1]) > 0) map[i - 1] = s + j - 1;
      i--; j--;
    } else if (b === 3) {
      map[i - 1] = s + j - 2; // timed from the first half; caption spans both
      i--; j -= 2;
    } else if (b === 1) i--;
    else j--;
  }
  const matched = map.filter((x) => x >= 0);
  if (!matched.length) return null;
  return {
    lineId: -1,
    s: Math.min(...matched),
    e: Math.max(...matched),
    score: Math.max(0, 1 - cost[n][bestJ] / n),
    map,
  };
}

/** Every plausible read of a line in the transcript, best per overlapping cluster. */
export function findCandidates(line: ScriptLine, t: string[]): Candidate[] {
  const raw: Candidate[] = [];
  const heads = line.norm.slice(0, 2);
  for (let s = 0; s < t.length; s++) {
    if (!heads.some((h) => wordSim(h, t[s]) > 0)) continue;
    const c = alignAt(line.norm, t, s);
    if (c) raw.push({ ...c, lineId: line.id });
  }
  // de-duplicate windows that overlap: keep the higher score
  raw.sort((a, b) => a.s - b.s);
  const out: Candidate[] = [];
  for (const c of raw) {
    const last = out[out.length - 1];
    if (last && c.s <= last.e) {
      if (c.score > last.score) out[out.length - 1] = c;
    } else out.push(c);
  }
  return out;
}

/**
 * Count attempts: places where the speaker started the line, i.e. said its
 * opening words in order. Starts a couple of words apart are the same attempt.
 */
export function countStarts(line: ScriptLine, t: string[]): number {
  const k = Math.min(2, line.norm.length);
  let count = 0;
  let last = -10;
  for (let s = 0; s + k <= t.length; s++) {
    let ok = true;
    for (let i = 0; i < k; i++) if (wordSim(line.norm[i], t[s + i]) === 0) { ok = false; break; }
    if (ok && s - last > 2) { count++; last = s; }
  }
  return count;
}

export function planEdit(lines: ScriptLine[], words: Word[], sourceDuration?: number): EditPlan {
  const t = words.map((w) => normWord(w.word));
  const dur = sourceDuration ?? (words.length ? words[words.length - 1].end + 0.5 : 0);
  const perLine = lines.map((l) => findCandidates(l, t));

  // Usable reads: clean enough, and close to the best read of that line.
  const usable = perLine.map((cands) => {
    const best = Math.max(0, ...cands.map((c) => c.score));
    return cands.filter((c) => c.score >= CLEAN_THRESHOLD && c.score >= best - 0.15);
  });

  // DP over lines: keep reads in order, never overlapping. Matching more lines
  // wins; among equals, later reads win (the last clean take is the keeper).
  interface State { end: number; value: number; picks: (Candidate | null)[] }
  let states: State[] = [{ end: -1, value: 0, picks: [] }];
  const m = Math.max(1, t.length);
  for (let li = 0; li < lines.length; li++) {
    const next: State[] = [];
    for (const st of states) {
      next.push({ end: st.end, value: st.value - 1, picks: [...st.picks, null] });
      for (const c of usable[li]) {
        if (c.s <= st.end) continue;
        next.push({
          end: c.e,
          value: st.value + 1 + 0.2 * c.score + 0.1 * (c.s / m),
          picks: [...st.picks, c],
        });
      }
    }
    const byEnd = new Map<number, State>();
    for (const st of next) {
      const cur = byEnd.get(st.end);
      if (!cur || st.value > cur.value) byEnd.set(st.end, st);
    }
    states = [...byEnd.values()];
  }
  const best = states.reduce((a, b) => (b.value > a.value ? b : a));

  const results: LineResult[] = lines.map((l, i) => {
    const c = best.picks[i];
    return c
      ? { lineId: l.id, status: "kept", attempts: Math.max(1, countStarts(l, t)), chosen: c, score: c.score }
      : { lineId: l.id, status: "missing", attempts: countStarts(l, t) };
  });

  return { lines: results, ...buildSegments(results, words, dur) };
}

/** Turn kept reads into source time ranges, trimming long pauses inside a line. */
export function buildSegments(results: LineResult[], words: Word[], dur: number) {
  const segments: Segment[] = [];
  const kept = results.filter((r) => r.status === "kept" && r.chosen);
  for (let k = 0; k < kept.length; k++) {
    const c = kept[k].chosen!;
    const idx = c.map.filter((x) => x >= 0);
    // split the read wherever the speaker paused for too long
    let groupStart = idx[0];
    let prev = idx[0];
    const groups: [number, number][] = [];
    for (const x of idx.slice(1)) {
      if (words[x].start - words[prev].end > MAX_GAP) {
        groups.push([groupStart, prev]);
        groupStart = x;
      }
      prev = x;
    }
    groups.push([groupStart, prev]);
    groups.forEach(([a, b], gi) => {
      const first = gi === 0;
      const last = gi === groups.length - 1;
      // pad around the words, but never into a neighbouring word (an "um" or a fluff)
      const prevEnd = a > 0 ? words[a - 1].end + 0.02 : -Infinity;
      const nextStart = b + 1 < words.length ? words[b + 1].start - 0.02 : Infinity;
      segments.push({
        lineId: c.lineId,
        start: Math.max(prevEnd, words[a].start - (first ? LEAD_PAD : KEEP_GAP / 2)),
        end: Math.min(nextStart, words[b].end + (last ? TAIL_PAD : KEEP_GAP / 2)),
      });
    });
  }
  // clamp and stop segments overlapping
  for (let i = 0; i < segments.length; i++) {
    const sg = segments[i];
    sg.start = Math.max(0, sg.start, i > 0 ? segments[i - 1].end : 0);
    sg.end = Math.min(dur || Infinity, sg.end);
    if (sg.end < sg.start) sg.end = sg.start;
  }
  const filtered = segments.filter((s) => s.end - s.start > 0.05);
  const outputDuration = filtered.reduce((a, s) => a + (s.end - s.start), 0);
  return { segments: filtered, sourceDuration: dur, outputDuration };
}

/** Re-plan after the person overrides a line (drop it, or bring a missing one back is not possible). */
export function withLineDropped(plan: EditPlan, words: Word[], dropped: Set<number>): EditPlan {
  const lines = plan.lines.map((l) =>
    dropped.has(l.lineId) && l.status === "kept" ? { ...l, status: "missing" as const } : l,
  );
  return { ...plan, lines, ...buildSegments(lines, words, plan.sourceDuration) };
}
