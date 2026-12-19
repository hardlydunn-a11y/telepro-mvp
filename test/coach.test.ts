import { describe, expect, it } from "vitest";
import { splitScript } from "../lib/script";
import { planEdit, type Word } from "../lib/align";
import { coachTake, type GazeSample } from "../lib/coach";
import { classify, poseFrom } from "../lib/gaze";

function speak(text: string, gap = 0.3): Word[] {
  const out: Word[] = [];
  let t = 0;
  for (const tok of text.split(/\s+/)) {
    if (tok === "|") { t += 1.5; continue; }
    out.push({ word: tok, start: t, end: t + gap * 0.8 });
    t += gap;
  }
  return out;
}

const SCRIPT = `G'day, I'm Dave from Northside Plumbing.
Most leaky taps cost you more than you think.
We fix them in under an hour, guaranteed.
Book online today and get ten percent off.`;
const lines = splitScript(SCRIPT);

describe("coachTake", () => {
  it("a clean, well-paced take needs nothing redone", () => {
    const words = speak(lines.map((l) => l.text).join(" "), 0.4); // 150 wpm
    const plan = planEdit(lines, words);
    const r = coachTake(lines, words, plan);
    expect(r.pace).toBe("good");
    expect(r.wpm).toBeGreaterThan(140);
    expect(r.redo).toEqual([]);
    expect(r.eyeContact).toBeNull(); // no face data
  });

  it("flags rushing", () => {
    const words = speak(lines.map((l) => l.text).join(" "), 0.25); // 240 wpm
    const r = coachTake(lines, words, planEdit(lines, words));
    expect(r.pace).toBe("too-fast");
    expect(r.lines.every((l) => l.reasons.includes("too-fast"))).toBe(true);
  });

  it("counts fillers, and only blames lines where they stay in the video", () => {
    const words = speak(
      "G'day I'm Dave from Northside Plumbing | um | Most leaky taps cost you uh more than you think | We fix them in under an hour guaranteed | Book online today and get ten percent off",
      0.4,
    );
    const r = coachTake(lines, words, planEdit(lines, words));
    expect(r.fillersInTake).toBe(2);
    expect(r.fillersInVideo).toBe(1); // the "um" in the pause is cut
    expect(r.lines[1].reasons).toContain("filler");
    expect(r.redo).toEqual([1]);
  });

  it("never keeps a filler that sits right after a line", () => {
    const words = speak("G'day I'm Dave from Northside Plumbing um Most leaky taps cost you more than you think We fix them in under an hour guaranteed Book online today and get ten percent off", 0.4);
    const r = coachTake(lines, words, planEdit(lines, words));
    expect(r.fillersInTake).toBe(1);
    expect(r.fillersInVideo).toBe(0);
  });

  it("reports retakes and lines it never heard", () => {
    const words = speak(
      "G'day I'm Dave from Northside Plumbing | Most leaky taps cost | Most leaky taps cost you more than you think | Book online today and get ten percent off",
      0.4,
    );
    const r = coachTake(lines, words, planEdit(lines, words));
    expect(r.retakes).toBe(1);
    expect(r.lines[2].reasons).toEqual(["not-heard"]);
    expect(r.redo).toContain(2);
  });

  it("flags a line where the eyes left the lens", () => {
    const words = speak(lines.map((l) => l.text).join(" "), 0.4);
    const plan = planEdit(lines, words);
    const seg = plan.segments.find((s) => s.lineId === 2)!;
    const gaze: GazeSample[] = [];
    for (let t = 0; t < 12; t += 0.2) gaze.push({ t, face: true, off: t >= seg.start && t <= seg.end });
    const r = coachTake(lines, words, plan, gaze);
    expect(r.lines[2].reasons).toContain("looked-away");
    expect(r.lines[0].reasons).not.toContain("looked-away");
    expect(r.eyeContact!).toBeGreaterThan(0.5);
    expect(r.eyeContact!).toBeLessThan(0.9);
  });
});

describe("gaze", () => {
  const at = (h: number) => poseFrom({ eyeLookInLeft: h > 0 ? h : 0, eyeLookOutRight: h > 0 ? h : 0, eyeLookOutLeft: h < 0 ? -h : 0, eyeLookInRight: h < 0 ? -h : 0 });

  it("learns the speaker's own lens pose, then flags big drift", () => {
    const raw = [];
    for (let t = 0; t < 3; t += 0.2) raw.push({ t, pose: at(0.1) }); // reading under the lens
    raw.push({ t: 3.2, pose: at(0.12) });
    raw.push({ t: 3.4, pose: at(0.7) }); // glanced off to the side
    raw.push({ t: 3.6, pose: null }); // face lost
    const out = classify(raw);
    expect(out[out.length - 3]).toEqual({ t: 3.2, face: true, off: false });
    expect(out[out.length - 2].off).toBe(true);
    expect(out[out.length - 1]).toEqual({ t: 3.6, face: false, off: false });
  });
});
