// Burned-in captions use the script's own words (spelled right), timed by the
// transcript words they were matched to.

import type { EditPlan, Segment, Word } from "./align";
import type { ScriptLine } from "./script";

export interface Caption {
  start: number; // output timeline seconds
  end: number;
  text: string;
}

const MAX_WORDS = 4;

/** Map a source time to the edited (output) timeline, or null if it was cut. */
export function toOutputTime(t: number, segments: Segment[]): number | null {
  let offset = 0;
  for (const s of segments) {
    if (t >= s.start && t <= s.end) return offset + (t - s.start);
    offset += s.end - s.start;
  }
  return null;
}

function clampToSegments(t: number, segments: Segment[], lineId: number): number {
  const own = segments.filter((s) => s.lineId === lineId);
  for (const s of own) if (t >= s.start && t <= s.end) return t;
  // snap into the nearest segment of the same line
  let best = own[0]?.start ?? t;
  let dist = Infinity;
  for (const s of own) {
    for (const edge of [s.start, s.end]) {
      if (Math.abs(edge - t) < dist) { dist = Math.abs(edge - t); best = edge; }
    }
  }
  return best;
}

export function buildCaptions(plan: EditPlan, lines: ScriptLine[], words: Word[]): Caption[] {
  const caps: Caption[] = [];
  for (const r of plan.lines) {
    if (r.status !== "kept" || !r.chosen) continue;
    const line = lines[r.lineId];
    const map = r.chosen.map;
    // timing for every script word; fill misses by interpolation
    const starts: (number | null)[] = map.map((ti) => (ti >= 0 ? words[ti].start : null));
    const ends: (number | null)[] = map.map((ti) => (ti >= 0 ? words[ti].end : null));
    for (let i = 0; i < starts.length; i++) {
      if (starts[i] !== null) continue;
      const prevEnd = [...ends.slice(0, i)].reverse().find((x) => x !== null) ?? null;
      const nextStart = starts.slice(i + 1).find((x) => x !== null) ?? null;
      const a = prevEnd ?? nextStart ?? 0;
      const b = nextStart ?? prevEnd ?? a;
      starts[i] = a;
      ends[i] = Math.max(a, b);
    }
    // chunk words, breaking after punctuation or every MAX_WORDS
    let chunk: number[] = [];
    const flush = () => {
      if (!chunk.length) return;
      const s = clampToSegments(starts[chunk[0]]!, plan.segments, r.lineId);
      const e = clampToSegments(ends[chunk[chunk.length - 1]]!, plan.segments, r.lineId);
      const os = toOutputTime(s, plan.segments);
      const oe = toOutputTime(e, plan.segments);
      if (os !== null && oe !== null) {
        caps.push({ start: os, end: Math.max(oe, os + 0.3), text: chunk.map((i) => line.display[i]).join(" ") });
      }
      chunk = [];
    };
    line.display.forEach((w, i) => {
      chunk.push(i);
      if (chunk.length >= MAX_WORDS || /[.,!?;:…]$/.test(w)) flush();
    });
    flush();
  }
  // no overlaps: each caption ends where the next begins at the latest
  caps.sort((a, b) => a.start - b.start);
  for (let i = 0; i < caps.length - 1; i++) caps[i].end = Math.min(caps[i].end + 0.15, caps[i + 1].start);
  return caps;
}
