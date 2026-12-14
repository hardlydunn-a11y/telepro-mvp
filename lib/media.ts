// Recorder format picking. MP4 first: it seeks reliably and posts everywhere.

const PREFERRED = [
  "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
  "video/mp4;codecs=avc1,mp4a",
  "video/mp4",
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
];

export function pickMimeType(): string {
  if (typeof MediaRecorder === "undefined") return "";
  return PREFERRED.find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
}

export function extFor(mime: string): string {
  return mime.includes("mp4") ? "mp4" : "webm";
}
