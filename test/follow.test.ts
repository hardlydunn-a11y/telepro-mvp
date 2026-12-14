import { describe, expect, it } from "vitest";
import { follow } from "../lib/follow";
import { tokenize } from "../lib/script";

const script = tokenize("Most leaky taps cost you more than you think. We fix them in under an hour, guaranteed.");

describe("follow", () => {
  it("advances as words are heard", () => {
    expect(follow(script, 0, tokenize("most leaky taps"))).toBe(3);
    expect(follow(script, 3, tokenize("most leaky taps cost you more"))).toBe(6);
  });
  it("jumps back on a retake", () => {
    expect(follow(script, 6, tokenize("sorry most leaky taps"))).toBe(3);
  });
  it("ignores noise", () => {
    expect(follow(script, 3, tokenize("hang on a sec"))).toBe(3);
  });
});
