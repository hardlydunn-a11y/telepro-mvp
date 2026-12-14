// Render the cut: play each kept segment of the take into a 9:16 canvas with
// captions drawn on top, and record the canvas plus audio. Runs in real time
// (a 40 second cut takes about 40 seconds) and needs no server or ffmpeg.

import type { Segment } from "./align";
import type { Caption } from "./captions";
import { pickMimeType } from "./media";

const W = 1080;
const H = 1920;

export interface RenderOptions {
  source: Blob;
  segments: Segment[];
  captions: Caption[];
  onProgress?: (fraction: number) => void;
}

function waitFor(el: HTMLMediaElement, event: string): Promise<void> {
  return new Promise((resolve) => el.addEventListener(event, () => resolve(), { once: true }));
}

function drawCover(ctx: CanvasRenderingContext2D, v: HTMLVideoElement) {
  const vw = v.videoWidth || W;
  const vh = v.videoHeight || H;
  const scale = Math.max(W / vw, H / vh);
  const dw = vw * scale;
  const dh = vh * scale;
  ctx.drawImage(v, (W - dw) / 2, (H - dh) / 2, dw, dh);
}

function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(next).width > max && cur) { lines.push(cur); cur = w; }
    else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}

export function drawCaption(ctx: CanvasRenderingContext2D, text: string) {
  ctx.save();
  ctx.font = "800 76px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  const lines = wrap(ctx, text, W - 160);
  const lh = 92;
  const baseY = H * 0.7 - ((lines.length - 1) * lh) / 2;
  lines.forEach((l, i) => {
    const y = baseY + i * lh;
    ctx.lineWidth = 14;
    ctx.strokeStyle = "rgba(0,0,0,0.85)";
    ctx.strokeText(l, W / 2, y);
    ctx.fillStyle = "#fff";
    ctx.fillText(l, W / 2, y);
  });
  ctx.restore();
}

export async function renderCut({ source, segments, captions, onProgress }: RenderOptions): Promise<Blob> {
  const total = segments.reduce((a, s) => a + (s.end - s.start), 0);
  const url = URL.createObjectURL(source);
  const video = document.createElement("video");
  video.src = url;
  video.playsInline = true;
  video.muted = false;
  video.preload = "auto";
  await waitFor(video, "loadedmetadata");

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;

  const Ctx = window.AudioContext || (window as any).webkitAudioContext;
  const audioCtx: AudioContext = new Ctx();
  await audioCtx.resume();
  const srcNode = audioCtx.createMediaElementSource(video);
  const dest = audioCtx.createMediaStreamDestination();
  srcNode.connect(dest);

  const stream = new MediaStream([
    ...canvas.captureStream(30).getVideoTracks(),
    ...dest.stream.getAudioTracks(),
  ]);
  const mimeType = pickMimeType();
  const rec = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6_000_000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const stopped = new Promise<void>((r) => (rec.onstop = () => r()));

  let outBase = 0; // output time at the start of the current segment
  let running = true;
  let current: Segment | null = null;
  const draw = () => {
    if (!running) return;
    if (current) {
      drawCover(ctx, video);
      const outT = outBase + Math.max(0, video.currentTime - current.start);
      const cap = captions.find((c) => outT >= c.start && outT < c.end);
      if (cap) drawCaption(ctx, cap.text);
      onProgress?.(Math.min(1, outT / total));
    }
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);

  try {
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      video.currentTime = seg.start;
      await waitFor(video, "seeked");
      current = seg;
      drawCover(ctx, video);
      if (i === 0) rec.start(250);
      else rec.resume();
      await video.play();
      await new Promise<void>((resolve) => {
        const tick = () => {
          if (video.currentTime >= seg.end || video.ended) resolve();
          else requestAnimationFrame(tick);
        };
        tick();
      });
      video.pause();
      rec.pause();
      outBase += seg.end - seg.start;
    }
  } finally {
    running = false;
    if (rec.state !== "inactive") rec.stop();
    await stopped;
    audioCtx.close().catch(() => {});
    URL.revokeObjectURL(url);
  }
  onProgress?.(1);
  return new Blob(chunks, { type: (mimeType || "video/webm").split(";")[0] });
}
