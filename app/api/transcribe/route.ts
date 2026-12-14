// Speech-to-text with word timings, which the auto-edit needs.
// Uses OpenAI whisper-1 (word timestamps). Key lives in OPENAI_API_KEY.

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return Response.json({ error: "Transcription isn't set up yet (OPENAI_API_KEY missing)." }, { status: 503 });

  const form = await req.formData();
  const audio = form.get("audio");
  const prompt = String(form.get("script") ?? "").slice(0, 900);
  if (!(audio instanceof Blob)) return Response.json({ error: "No audio received." }, { status: 400 });

  const body = new FormData();
  body.append("file", audio, "take.wav");
  body.append("model", "whisper-1");
  body.append("response_format", "verbose_json");
  body.append("timestamp_granularities[]", "word");
  // Priming with the script helps spelling of names; whisper keeps fillers it hears.
  if (prompt) body.append("prompt", prompt);

  const r = await fetch("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}` },
    body,
  });
  if (!r.ok) {
    const detail = await r.text();
    console.error("transcription failed", r.status, detail);
    return Response.json({ error: "Transcription failed. Try again." }, { status: 502 });
  }
  const data = (await r.json()) as { text: string; duration?: number; words?: { word: string; start: number; end: number }[] };
  return Response.json({ text: data.text, duration: data.duration, words: data.words ?? [] });
}
