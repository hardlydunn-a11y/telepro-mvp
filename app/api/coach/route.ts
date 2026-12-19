// A short, human coaching note on the take, written from the measured numbers.

import Anthropic from "@anthropic-ai/sdk";

export const runtime = "nodejs";
export const maxDuration = 60;

const client = new Anthropic(); // reads ANTHROPIC_API_KEY

export async function POST(req: Request) {
  if (!process.env.ANTHROPIC_API_KEY) {
    return Response.json({ error: "Coaching isn't set up yet (ANTHROPIC_API_KEY missing)." }, { status: 503 });
  }
  const { script, report } = (await req.json()) as { script?: string; report?: unknown };
  if (!script || !report) return Response.json({ error: "Missing take details." }, { status: 400 });

  try {
    const response = await client.beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 1500,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low" },
      system:
        "You are a friendly on-camera coach for everyday Australian professionals (tradies, agents, coaches) filming short videos on their phone. " +
        "You get the script and measurements from one take. Write a coaching note of at most 3 short sentences in Australian English, spoken to them as 'you'. " +
        "Start with one genuine thing they did well. Then give the one or two changes that would most improve the next take, specific to the numbers and lines given (quote a few words of a line if it helps). " +
        "Plain words, no jargon, no lists, no emojis, no headings. Never mention numbers that aren't in the measurements. " +
        "Guide: a good pace is 125 to 170 words per minute; eye contact above 80% is strong; a few retakes are normal and get cut automatically, so never criticise retakes.",
      messages: [
        {
          role: "user",
          content: `<script>\n${script.slice(0, 6000)}\n</script>\n<measurements>\n${JSON.stringify(report).slice(0, 6000)}\n</measurements>`,
        },
      ],
    });
    if (response.stop_reason === "refusal") return Response.json({ error: "No coaching note this time." }, { status: 422 });
    const text = response.content.find((b) => b.type === "text");
    return Response.json({ note: text && "text" in text ? text.text.trim() : "" });
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) return Response.json({ error: "Busy right now, try again in a minute." }, { status: 429 });
    if (err instanceof Anthropic.APIError) {
      console.error("coach API error", err.status, err.message);
      return Response.json({ error: "Coaching service error." }, { status: 502 });
    }
    console.error("coach failed", err);
    return Response.json({ error: "Coaching failed." }, { status: 500 });
  }
}
