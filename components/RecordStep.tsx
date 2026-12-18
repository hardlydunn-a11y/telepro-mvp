"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { splitScript } from "../lib/script";
import { follow } from "../lib/follow";
import { tokenize } from "../lib/script";
import { pickMimeType } from "../lib/media";
import { GazeTracker } from "../lib/gaze";
import type { GazeSample } from "../lib/coach";

type Mode = "voice" | "auto" | "tap";

export interface Take {
  blob: Blob;
  mime: string;
  gaze: GazeSample[];
}

export function RecordStep({ script, onBack, onDone }: { script: string; onBack: () => void; onDone: (t: Take) => void }) {
  const lines = useMemo(() => splitScript(script), [script]);
  const flat = useMemo(() => lines.flatMap((l) => l.norm), [lines]);
  const lineStarts = useMemo(() => {
    const s: number[] = [];
    let i = 0;
    for (const l of lines) { s.push(i); i += l.norm.length; }
    return s;
  }, [lines]);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const speechRef = useRef<any>(null);
  const recordingRef = useRef(false);

  const [error, setError] = useState<string | null>(null);
  const [pos, setPos] = useState(0); // next script word to read
  const [recording, setRecording] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [mode, setMode] = useState<Mode>("voice");
  const [notice, setNotice] = useState<string | null>(null);
  const [wpm, setWpm] = useState(140);
  const [fontSize, setFontSize] = useState(26);
  const gazeRef = useRef<GazeTracker | null>(null);
  const gazeSamplesRef = useRef<GazeSample[]>([]);
  const [lookAway, setLookAway] = useState(false);

  const hasSpeech = typeof window !== "undefined" && !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

  // camera on
  useEffect(() => {
    let cancelled = false;
    navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: "user", width: { ideal: 1080 }, height: { ideal: 1920 }, aspectRatio: { ideal: 9 / 16 } },
        audio: { echoCancellation: true, noiseSuppression: true },
      })
      .then((stream) => {
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
        streamRef.current = stream;
        if (videoRef.current) videoRef.current.srcObject = stream;
      })
      .catch(() => setError("Telepro needs your camera and microphone. Allow them in your browser settings, then try again."));
    if (!hasSpeech) setMode("auto");
    const tracker = new GazeTracker();
    gazeRef.current = tracker;
    tracker.load(); // optional: coaching skips eye contact if this fails
    return () => {
      cancelled = true;
      tracker.close();
      streamRef.current?.getTracks().forEach((t) => t.stop());
      stopSpeech();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // timer
  useEffect(() => {
    if (!recording) return;
    const started = Date.now() - elapsed * 1000;
    const id = setInterval(() => setElapsed((Date.now() - started) / 1000), 250);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recording]);

  // auto scroll
  useEffect(() => {
    if (!recording || mode !== "auto") return;
    const id = setInterval(() => setPos((p) => Math.min(flat.length, p + 1)), 60000 / wpm);
    return () => clearInterval(id);
  }, [recording, mode, wpm, flat.length]);

  // Live nudge: if the eyes have been off the lens for about a second, say so.
  useEffect(() => {
    if (!recording) return;
    let offFor = 0;
    const id = setInterval(() => {
      const live = gazeRef.current?.live;
      offFor = live?.face && live.off ? offFor + 1 : 0;
      setLookAway(offFor >= 4);
    }, 250);
    return () => clearInterval(id);
  }, [recording]);

  function startSpeech() {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) return;
    const sr = new SR();
    sr.lang = "en-AU";
    sr.continuous = true;
    sr.interimResults = true;
    sr.onresult = (e: any) => {
      let heard = "";
      for (let i = Math.max(0, e.results.length - 3); i < e.results.length; i++) heard += " " + e.results[i][0].transcript;
      const tokens = tokenize(heard).slice(-8);
      setPos((p) => follow(flat, p, tokens));
    };
    sr.onerror = (e: any) => {
      if (e.error === "no-speech" || e.error === "aborted") return;
      setMode("tap");
      setNotice("Voice-follow isn't available on this phone while recording. Tap the script to move to the next line.");
    };
    sr.onend = () => {
      if (recordingRef.current && speechRef.current === sr) {
        try { sr.start(); } catch { /* already started */ }
      }
    };
    speechRef.current = sr;
    try { sr.start(); } catch { /* ignore */ }
  }

  function stopSpeech() {
    const sr = speechRef.current;
    speechRef.current = null;
    try { sr?.stop(); } catch { /* ignore */ }
  }

  async function start() {
    if (!streamRef.current) return;
    setPos(0);
    setElapsed(0);
    for (let n = 3; n > 0; n--) {
      setCountdown(n);
      await new Promise((r) => setTimeout(r, 800));
    }
    setCountdown(0);
    const mimeType = pickMimeType();
    const rec = new MediaRecorder(streamRef.current, mimeType ? { mimeType } : undefined);
    chunksRef.current = [];
    rec.ondataavailable = (e) => e.data.size && chunksRef.current.push(e.data);
    rec.onstop = () => {
      const type = (rec.mimeType || mimeType || "video/webm").split(";")[0];
      onDone({ blob: new Blob(chunksRef.current, { type }), mime: type, gaze: gazeSamplesRef.current });
    };
    rec.start(500);
    recRef.current = rec;
    recordingRef.current = true;
    setRecording(true);
    if (mode === "voice") startSpeech();
    if (videoRef.current) gazeRef.current?.start(videoRef.current);
  }

  function stop() {
    recordingRef.current = false;
    setRecording(false);
    stopSpeech();
    gazeSamplesRef.current = gazeRef.current?.stop() ?? [];
    setLookAway(false);
    recRef.current?.stop();
  }

  const lineIdx = Math.max(0, lineStarts.findLastIndex((s) => s <= Math.min(pos, flat.length - 1)));
  const line = lines[lineIdx];
  const next = lines[lineIdx + 1];
  const wordInLine = pos - (lineStarts[lineIdx] ?? 0);

  function tapBand(e: React.MouseEvent) {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const back = e.clientX - rect.left < rect.width * 0.3;
    if (back) setPos(wordInLine > 0 ? lineStarts[lineIdx] : lineStarts[Math.max(0, lineIdx - 1)]);
    else setPos(lineStarts[Math.min(lines.length - 1, lineIdx + 1)]);
  }

  if (error) {
    return (
      <main className="screen center">
        <p>{error}</p>
        <button className="btn secondary" onClick={onBack}>Back</button>
      </main>
    );
  }

  const mm = Math.floor(elapsed / 60);
  const ss = String(Math.floor(elapsed % 60)).padStart(2, "0");

  return (
    <main className="record">
      <video ref={videoRef} className="preview" autoPlay playsInline muted />

      {/* Eye-line guide: look-here marker right under the front camera, script just below it. */}
      <div className="eyeline">
        <div className={`look-here${lookAway ? " nudge" : ""}`} aria-hidden>
          <span className="dot" />
          <span className="look-label">{lookAway ? "eyes up here" : "look here"}</span>
        </div>
        <div className="band" style={{ fontSize }} onClick={tapBand} role="button" aria-label="Script. Tap right for next line, left to go back.">
          {line && (
            <p className="current">
              {line.display.map((w, i) => (
                <span key={i} className={i < wordInLine ? "read" : i === wordInLine ? "now" : ""}>{w} </span>
              ))}
            </p>
          )}
          {next && <p className="next">{next.text}</p>}
        </div>
      </div>

      {countdown > 0 && <div className="countdown">{countdown}</div>}
      {notice && <div className="notice" onClick={() => setNotice(null)}>{notice}</div>}

      <div className="controls">
        {!recording && (
          <div className="settings">
            <div className="seg">
              {hasSpeech && <button className={mode === "voice" ? "on" : ""} onClick={() => setMode("voice")}>Voice</button>}
              <button className={mode === "auto" ? "on" : ""} onClick={() => setMode("auto")}>Auto</button>
              <button className={mode === "tap" ? "on" : ""} onClick={() => setMode("tap")}>Tap</button>
            </div>
            {mode === "auto" && (
              <label className="slider">Speed {wpm} wpm
                <input type="range" min={90} max={200} step={5} value={wpm} onChange={(e) => setWpm(+e.target.value)} />
              </label>
            )}
            <label className="slider">Text size
              <input type="range" min={18} max={40} value={fontSize} onChange={(e) => setFontSize(+e.target.value)} />
            </label>
            <p className="tip">Fluffed a line? Pause, then say the whole line again. Telepro keeps the clean one.</p>
          </div>
        )}
        <div className="row">
          {!recording ? (
            <>
              <button className="btn ghost" onClick={onBack}>Script</button>
              <button className="rec-btn" aria-label="Start recording" onClick={start} disabled={countdown > 0} />
              <span className="ghost-space" />
            </>
          ) : (
            <>
              <span className="timer">● {mm}:{ss}</span>
              <button className="rec-btn on" aria-label="Stop recording" onClick={stop} />
              <span className="ghost-space" />
            </>
          )}
        </div>
      </div>
    </main>
  );
}
