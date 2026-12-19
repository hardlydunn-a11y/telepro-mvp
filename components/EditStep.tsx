"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { splitScript } from "../lib/script";
import { planEdit, withLineDropped, type EditPlan, type Word } from "../lib/align";
import { buildCaptions } from "../lib/captions";
import { extractWav } from "../lib/audio";
import { coachTake, fallbackNote, summaryForAI, REASON_TEXT, PACE_MAX, PACE_MIN } from "../lib/coach";
import type { Take } from "./RecordStep";

export interface EditResult {
  plan: EditPlan;
  words: Word[];
  coachNote?: string;
}

type Phase = "audio" | "transcribe" | "match" | "ready" | "error";

export function EditStep({
  script, take, cached, onAnalysed, onRetake, onExport,
}: {
  script: string;
  take: Take;
  cached: EditResult | null;
  onAnalysed: (r: EditResult) => void;
  onRetake: () => void;
  onExport: (r: EditResult & { captions: ReturnType<typeof buildCaptions> }) => void;
}) {
  const lines = useMemo(() => splitScript(script), [script]);
  const [phase, setPhase] = useState<Phase>(cached ? "ready" : "audio");
  const [error, setError] = useState("");
  const [base, setBase] = useState<EditResult | null>(cached);
  const [dropped, setDropped] = useState<Set<number>>(new Set());
  const videoRef = useRef<HTMLVideoElement>(null);
  const [caption, setCaption] = useState("");
  const url = useMemo(() => URL.createObjectURL(take.blob), [take.blob]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);

  useEffect(() => {
    if (cached) return;
    let cancelled = false;
    (async () => {
      try {
        setPhase("audio");
        const { wav, duration } = await extractWav(take.blob);
        if (wav.size > 4_200_000) throw new Error("That take is too long for the trial version. Keep it under about 2 minutes.");
        setPhase("transcribe");
        const form = new FormData();
        form.append("audio", wav, "take.wav");
        form.append("script", script);
        const r = await fetch("/api/transcribe", { method: "POST", body: form });
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || "Transcription failed.");
        if (cancelled) return;
        setPhase("match");
        const words: Word[] = data.words;
        const plan = planEdit(lines, words, duration);
        setBase({ plan, words });
        onAnalysed({ plan, words });
        setPhase("ready");
      } catch (e) {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : String(e));
        setPhase("error");
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [take.blob]);

  const plan = useMemo(() => (base ? withLineDropped(base.plan, base.words, dropped) : null), [base, dropped]);
  const captions = useMemo(() => (plan && base ? buildCaptions(plan, lines, base.words) : []), [plan, base, lines]);

  // Coach on the automatic edit (before any lines the person cut themselves).
  const report = useMemo(() => (base ? coachTake(lines, base.words, base.plan, take.gaze) : null), [base, lines, take.gaze]);
  const [note, setNote] = useState<string | null>(cached?.coachNote ?? null);
  useEffect(() => {
    if (!report || !base || note !== null) return;
    let cancelled = false;
    fetch("/api/coach", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ script, report: summaryForAI(report, lines) }),
    })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok || !d.note) throw new Error(d.error);
        return d.note as string;
      })
      .catch(() => fallbackNote(report))
      .then((n) => {
        if (cancelled) return;
        setNote(n);
        onAnalysed({ ...base, coachNote: n });
      });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [report]);

  // Preview: play the source but jump over everything that was cut.
  function playPreview() {
    const v = videoRef.current;
    if (!v || !plan?.segments.length) return;
    let k = 0;
    let outBase = 0;
    v.currentTime = plan.segments[0].start;
    v.play();
    const tick = () => {
      if (!plan || v.paused) return;
      const seg = plan.segments[k];
      if (v.currentTime >= seg.end) {
        outBase += seg.end - seg.start;
        k++;
        if (k >= plan.segments.length) { v.pause(); setCaption(""); return; }
        v.currentTime = plan.segments[k].start;
      }
      const outT = outBase + Math.max(0, v.currentTime - plan.segments[k].start);
      setCaption(captions.find((c) => outT >= c.start && outT < c.end)?.text ?? "");
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  if (phase === "error") {
    return (
      <main className="screen center">
        <p className="error">{error}</p>
        <button className="btn secondary" onClick={onRetake}>Record again</button>
      </main>
    );
  }

  if (phase !== "ready" || !plan || !base) {
    const labels: Record<Phase, string> = {
      audio: "Getting the audio ready…",
      transcribe: "Listening to your take…",
      match: "Finding your clean reads…",
      ready: "Nearly there…",
      error: "",
    };
    const label = labels[phase];
    return (
      <main className="screen center">
        <div className="spinner" />
        <p>{label}</p>
      </main>
    );
  }

  const fluffs = plan.lines.reduce((a, l) => a + Math.max(0, l.attempts - 1), 0);
  const saved = Math.max(0, plan.sourceDuration - plan.outputDuration);

  return (
    <main className="screen">
      <div className="preview-box">
        <video ref={videoRef} src={url} playsInline className="edit-video" onClick={playPreview} />
        {caption && <div className="cap-overlay">{caption}</div>}
        <button className="play" onClick={playPreview} aria-label="Play the cut">▶</button>
      </div>
      <p className="summary">
        {fluffs > 0 ? `Cut ${fluffs} retake${fluffs > 1 ? "s" : ""} and trimmed pauses. ` : "Trimmed the pauses. "}
        {Math.round(plan.sourceDuration)}s take → {Math.round(plan.outputDuration)}s video{saved > 1 ? ` (${Math.round(saved)}s saved)` : ""}.
      </p>

      {report && (
        <section className="coach" aria-label="Your coach">
          <h2>Your coach</h2>
          <div className="stats">
            <div className={`stat ${report.pace === null ? "na" : report.pace === "good" ? "good" : "warn"}`}>
              <b>{report.wpm ?? "–"}</b>
              <span>words/min<br />{report.pace === "good" ? "good pace" : report.pace === "too-fast" ? "a bit fast" : report.pace === "too-slow" ? "a bit slow" : ""}</span>
            </div>
            <div className={`stat ${report.fillersInVideo ? "warn" : "good"}`}>
              <b>{report.fillersInVideo}</b>
              <span>ums in video{report.fillersInTake > report.fillersInVideo ? <><br />{report.fillersInTake - report.fillersInVideo} cut</> : null}</span>
            </div>
            <div className={`stat ${report.eyeContact === null ? "na" : report.eyeContact >= 0.8 ? "good" : "warn"}`}>
              <b>{report.eyeContact === null ? "–" : `${Math.round(report.eyeContact * 100)}%`}</b>
              <span>eye contact{report.eyeContact === null ? <><br />not tracked</> : null}</span>
            </div>
          </div>
          <p className={`coach-note${note === null ? " loading" : ""}`}>{note ?? "Your coach is watching the take…"}</p>
          {report.redo.length ? (
            <>
              <p className="hint">Worth another go:</p>
              <ul className="redo">
                {report.redo.map((id) => {
                  const lc = report.lines[id];
                  return (
                    <li key={id}>
                      {lines[id].text}
                      <small>{lc.reasons.map((x) => REASON_TEXT[x]).join(", ")}</small>
                    </li>
                  );
                })}
              </ul>
              <p className="hint">Record again for a fresh take and give these lines extra care. Aim for {PACE_MIN} to {PACE_MAX} words a minute.</p>
            </>
          ) : (
            <p className="hint">Nothing needs redoing. This one&apos;s ready to post.</p>
          )}
        </section>
      )}

      <ol className="lines">
        {plan.lines.map((l) => {
          const base0 = base.plan.lines[l.lineId];
          const isDropped = dropped.has(l.lineId);
          return (
            <li key={l.lineId} className={l.status}>
              <span className="badge">
                {base0.status === "missing" ? "Not heard" : isDropped ? "Cut by you" : l.attempts > 1 ? `Kept take ${l.attempts}` : "Kept"}
              </span>
              <span className="text">{lines[l.lineId].text}</span>
              {base0.status === "kept" && (
                <button
                  className="link"
                  onClick={() => setDropped((d) => {
                    const n = new Set(d);
                    n.has(l.lineId) ? n.delete(l.lineId) : n.add(l.lineId);
                    return n;
                  })}
                >
                  {isDropped ? "Put back" : "Cut"}
                </button>
              )}
            </li>
          );
        })}
      </ol>

      <div className="spacer" />
      <div className="row">
        <button className="btn secondary" onClick={onRetake}>Record again</button>
        <button className="btn primary" disabled={!plan.segments.length} onClick={() => onExport({ plan, words: base.words, captions })}>
          Make my video
        </button>
      </div>
    </main>
  );
}
