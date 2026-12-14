import { describe, expect, it } from "vitest";
import { splitScript } from "../lib/script";
import { planEdit, withLineDropped, type Word } from "../lib/align";
import { buildCaptions } from "../lib/captions";

/** Fake a transcript: words spaced 0.3s apart, with optional pauses ("|"). */
function speak(text: string, start = 0): Word[] {
  const out: Word[] = [];
  let t = start;
  for (const tok of text.split(/\s+/)) {
    if (tok === "|") { t += 1.5; continue; }
    out.push({ word: tok, start: t, end: t + 0.25 });
    t += 0.3;
  }
  return out;
}

const SCRIPT = `G'day, I'm Dave from Northside Plumbing.
Most leaky taps cost you more than you think. We fix them in under an hour, guaranteed.
Book online today and get ten percent off.`;

describe("planEdit", () => {
  const lines = splitScript(SCRIPT);

  it("splits the script into sentences", () => {
    expect(lines.map((l) => l.text)).toEqual([
      "G'day, I'm Dave from Northside Plumbing.",
      "Most leaky taps cost you more than you think.",
      "We fix them in under an hour, guaranteed.",
      "Book online today and get ten percent off.",
    ]);
  });

  it("keeps a clean single take whole", () => {
    const words = speak(lines.map((l) => l.text).join(" "));
    const plan = planEdit(lines, words);
    expect(plan.lines.every((l) => l.status === "kept")).toBe(true);
    expect(plan.lines.every((l) => l.attempts === 1)).toBe(true);
  });

  it("hero demo: two fluffed lines become a clean cut", () => {
    const words = speak(
      "G'day I'm Dave from Northside Plumbing | " +
        "Most leaky taps cost you uh | sorry | " +
        "Most leaky taps cost you more than you think | " +
        "We fix them in under an hour guaranteed | " +
        "Book online today and get um ten per | hang on | " +
        "Book online today and get 10 percent off",
    );
    const plan = planEdit(lines, words);
    expect(plan.lines.map((l) => l.status)).toEqual(["kept", "kept", "kept", "kept"]);
    expect(plan.lines[1].attempts).toBe(2);
    expect(plan.lines[3].attempts).toBe(2);

    // the kept read of line 2 is the second one (starts after "sorry")
    const sorry = words.find((w) => w.word === "sorry")!;
    const seg2 = plan.segments.filter((s) => s.lineId === 1);
    expect(seg2[0].start).toBeGreaterThan(sorry.end);
    // nothing kept contains the fluff words
    for (const fluff of ["uh", "sorry", "hang", "um"]) {
      const w = words.find((x) => x.word === fluff)!;
      const inside = plan.segments.some((s) => w.start >= s.start && w.end <= s.end);
      expect(inside, fluff).toBe(false);
    }
    // the cut is shorter than the raw take
    expect(plan.outputDuration).toBeLessThan(plan.sourceDuration - 4);

    const caps = buildCaptions(plan, lines, words);
    expect(caps[0].text).toBe("G'day,");
    expect(caps[1].text).toBe("I'm Dave from Northside");
    expect(caps.map((c) => c.text).join(" ")).toContain("ten percent off.");
    for (let i = 1; i < caps.length; i++) expect(caps[i].start).toBeGreaterThanOrEqual(caps[i - 1].end - 1e-9);
  });

  it("keeps the last clean read when a line is read cleanly twice", () => {
    const words = speak(
      "G'day I'm Dave from Northside Plumbing | G'day I'm Dave from Northside Plumbing | " +
        "Most leaky taps cost you more than you think We fix them in under an hour guaranteed Book online today and get ten percent off",
    );
    const plan = planEdit(lines, words);
    const seg = plan.segments.find((s) => s.lineId === 0)!;
    expect(seg.start).toBeGreaterThan(2);
  });

  it("marks a skipped line missing and still cuts the rest", () => {
    const words = speak("G'day I'm Dave from Northside Plumbing | We fix them in under an hour guaranteed | Book online today and get ten percent off");
    const plan = planEdit(lines, words);
    expect(plan.lines.map((l) => l.status)).toEqual(["kept", "missing", "kept", "kept"]);
  });

  it("tolerates small transcription slips", () => {
    const words = speak("Gday Im Dave from North side Plumbing | Most leaky tap cost you more then you think | We fix em in under an hour guaranteed | Book online today and get ten percent off");
    const plan = planEdit(lines, words);
    expect(plan.lines.every((l) => l.status === "kept")).toBe(true);
  });

  it("trims a long pause inside a line", () => {
    const words = speak("G'day I'm Dave | from Northside Plumbing");
    const plan = planEdit(splitScript("G'day, I'm Dave from Northside Plumbing."), words);
    expect(plan.segments.length).toBe(2);
    expect(plan.outputDuration).toBeLessThan(words[words.length - 1].end - 1);
  });

  it("lets the person drop a line", () => {
    const words = speak(lines.map((l) => l.text).join(" "));
    const plan = planEdit(lines, words);
    const dropped = withLineDropped(plan, words, new Set([2]));
    expect(dropped.segments.some((s) => s.lineId === 2)).toBe(false);
    expect(dropped.outputDuration).toBeLessThan(plan.outputDuration);
  });
});
