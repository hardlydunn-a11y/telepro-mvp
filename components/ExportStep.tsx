"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { EditPlan } from "../lib/align";
import type { Caption } from "../lib/captions";
import { renderCut } from "../lib/render";
import { extFor } from "../lib/media";
import type { Take } from "./RecordStep";

export function ExportStep({
  script, take, plan, captions, onBack, onNew,
}: {
  script: string;
  take: Take;
  plan: EditPlan;
  captions: Caption[];
  onBack: () => void;
  onNew: () => void;
}) {
  const [progress, setProgress] = useState(0);
  const [out, setOut] = useState<Blob | null>(null);
  const [renderError, setRenderError] = useState("");
  const [postText, setPostText] = useState("");
  const [captionState, setCaptionState] = useState<"loading" | "ready" | "error">("loading");
  const [copied, setCopied] = useState(false);
  const started = useRef(false);
  const outUrl = useMemo(() => (out ? URL.createObjectURL(out) : ""), [out]);

  useEffect(() => {
    if (started.current) return; // strict-mode double run
    started.current = true;
    renderCut({ source: take.blob, segments: plan.segments, captions, onProgress: setProgress })
      .then(setOut)
      .catch((e) => setRenderError(e instanceof Error ? e.message : String(e)));
    fetch("/api/caption", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ script }) })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error);
        setPostText(`${d.caption}\n\n${d.hashtags.join(" ")}`);
        setCaptionState("ready");
      })
      .catch(() => setCaptionState("error"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filename = `telepro-${new Date().toISOString().slice(0, 10)}.${extFor(out?.type ?? take.mime)}`;

  async function share() {
    if (!out) return;
    const file = new File([out], filename, { type: out.type });
    if (navigator.canShare?.({ files: [file] })) {
      // Most apps drop shared text when a video is attached, so copy it first.
      // Not awaited: iOS only allows share() straight from the tap.
      if (postText) navigator.clipboard.writeText(postText).catch(() => {});
      try {
        await navigator.share({ files: [file], text: postText });
      } catch { /* cancelled */ }
    } else download();
  }

  function download() {
    if (!out) return;
    const a = document.createElement("a");
    a.href = outUrl;
    a.download = filename;
    a.click();
  }

  return (
    <main className="screen">
      {!out && !renderError && (
        <div className="center grow">
          <div className="spinner" />
          <p>Making your video… {Math.round(progress * 100)}%</p>
          <p className="hint">Keep Telepro open. It plays through once to build the cut.</p>
        </div>
      )}
      {renderError && (
        <div className="center grow">
          <p className="error">Couldn&apos;t make the video: {renderError}</p>
          <button className="btn secondary" onClick={onBack}>Back</button>
        </div>
      )}
      {out && (
        <>
          <video src={outUrl} controls playsInline className="final-video" />
          <label className="label" htmlFor="post">Caption and hashtags</label>
          {captionState === "loading" && <p className="hint">Writing your caption…</p>}
          {captionState === "error" && <p className="hint">Couldn&apos;t write a caption this time. Type your own below.</p>}
          <textarea id="post" className="post-input" value={postText} onChange={(e) => setPostText(e.target.value)} />
          <div className="row">
            <button
              className="btn secondary"
              onClick={async () => {
                await navigator.clipboard.writeText(postText);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? "Copied" : "Copy caption"}
            </button>
            <button className="btn secondary" onClick={download}>Save video</button>
          </div>
          <button className="btn primary big" onClick={share}>Post it</button>
          <p className="hint">Your caption is copied when you tap Post it, so you can paste it in Instagram, TikTok or Facebook.</p>
          <div className="row">
            <button className="link" onClick={onBack}>Back to edit</button>
            <button className="link" onClick={onNew}>New script</button>
          </div>
        </>
      )}
    </main>
  );
}
