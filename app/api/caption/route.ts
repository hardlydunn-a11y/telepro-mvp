// Writes the post caption and hashtags from the script.

import Anthropic from "@anthropic-ai/sdk";

export const runtime = "nodejs";
export const maxDuration = 60;

const client = new Anthropic(); // reads ANTHROPIC_API_KEY

const SCHEMA = {
  type: "object",
  properties: {
    caption: { type: "string" },
    hashtags: { type: "array", items: { type: "string" } },
  },
  required: ["caption", "hashtags"],
  additionalProperties: false,
} as const;

export async function POST(req: Request) {
  if (!process.env.ANTHROPIC_API_KEY) {
    return Response.json({ error: "Captions aren't set up yet (ANTHROPIC_API_KEY missing)." }, { status: 503 });
  }
  const { script, platform } = (await req.json()) as { script?: string; platform?: string };
  if (!script?.trim()) return Response.json({ error: "No script." }, { status: 400 });

  try {
    const response = await client.beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 2000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
      system:
        "You write social post captions for everyday Australian professionals (tradies, agents, coaches) posting short vertical videos. " +
        "Write in Australian English, plain and warm, no hype words, no emojis unless they fit naturally, at most one. " +
        "The caption is 1 to 3 short sentences that hook the reader and end with a simple call to action taken from the script if it has one. " +
        "Give 5 to 8 relevant hashtags without the # sign: a mix of niche, local and broad. Never invent facts that aren't in the script.",
      messages: [
        {
          role: "user",
          content: `Platform: ${platform || "Instagram Reels / TikTok"}\n\nVideo script:\n<script>\n${script.slice(0, 6000)}\n</script>`,
        },
      ],
    });
    if (response.stop_reason === "refusal") return Response.json({ error: "Couldn't write a caption for this one." }, { status: 422 });
    const text = response.content.find((b) => b.type === "text");
    const parsed = JSON.parse(text?.text ?? "{}") as { caption: string; hashtags: string[] };
    const hashtags = parsed.hashtags.map((h) => "#" + h.replace(/^#/, "").replace(/\s+/g, ""));
    return Response.json({ caption: parsed.caption, hashtags });
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) return Response.json({ error: "Busy right now, try again in a minute." }, { status: 429 });
    if (err instanceof Anthropic.APIError) {
      console.error("caption API error", err.status, err.message);
      return Response.json({ error: "Caption service error." }, { status: 502 });
    }
    console.error("caption failed", err);
    return Response.json({ error: "Caption failed." }, { status: 500 });
  }
}
