// Eye-line tracking while recording. Runs on the phone (MediaPipe face
// landmarks), a few times a second. Nothing is uploaded.
//
// We don't know exactly where each phone's lens is, so we learn the speaker's
// own "looking at the marker" pose from the first couple of seconds and flag
// readings that drift well away from it.

import type { GazeSample } from "./coach";

const WASM = "/mediapipe"; // copied from node_modules at install (see package.json)
const MODEL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

// How far from the baseline counts as "looking away". Tune on real phones.
const EYE_H = 0.3;
const EYE_V = 0.32;
const YAW_DEG = 18;
const PITCH_DEG = 15;
const BASELINE_SECS = 2.5;

export interface Pose { h: number; v: number; yaw: number; pitch: number }

type Shapes = Record<string, number>;

export function poseFrom(shapes: Shapes, matrix?: number[]): Pose {
  const g = (k: string) => shapes[k] ?? 0;
  // Positive h = looking to the speaker's right; positive v = looking up.
  const h = ((g("eyeLookInLeft") - g("eyeLookOutLeft")) + (g("eyeLookOutRight") - g("eyeLookInRight"))) / 2;
  const v = (g("eyeLookUpLeft") + g("eyeLookUpRight") - g("eyeLookDownLeft") - g("eyeLookDownRight")) / 2;
  let yaw = 0;
  let pitch = 0;
  if (matrix && matrix.length >= 16) {
    // column-major 4x4 rotation part
    const r02 = matrix[8], r12 = matrix[9], r22 = matrix[10];
    yaw = (Math.atan2(r02, r22) * 180) / Math.PI;
    pitch = (Math.asin(Math.max(-1, Math.min(1, -r12))) * 180) / Math.PI;
  }
  return { h, v, yaw, pitch };
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

export function isOff(p: Pose, base: Pose): boolean {
  return (
    Math.abs(p.h - base.h) > EYE_H ||
    Math.abs(p.v - base.v) > EYE_V ||
    Math.abs(p.yaw - base.yaw) > YAW_DEG ||
    Math.abs(p.pitch - base.pitch) > PITCH_DEG
  );
}

/** Classify raw poses against a baseline learned from the opening seconds. */
export function classify(raw: { t: number; pose: Pose | null }[]): GazeSample[] {
  const opening = raw.filter((r) => r.pose && r.t <= BASELINE_SECS).map((r) => r.pose!);
  const pool = opening.length >= 3 ? opening : raw.filter((r) => r.pose).map((r) => r.pose!);
  const base: Pose = {
    h: median(pool.map((p) => p.h)),
    v: median(pool.map((p) => p.v)),
    yaw: median(pool.map((p) => p.yaw)),
    pitch: median(pool.map((p) => p.pitch)),
  };
  return raw.map((r) => ({ t: r.t, face: !!r.pose, off: r.pose ? isOff(r.pose, base) : false }));
}

export class GazeTracker {
  private landmarker: any = null;
  private raw: { t: number; pose: Pose | null }[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private t0 = 0;
  /** Latest reading, for the live "look here" nudge. */
  live: { off: boolean; face: boolean } = { off: false, face: false };
  ready = false;

  async load(): Promise<boolean> {
    try {
      const { FaceLandmarker, FilesetResolver } = await import("@mediapipe/tasks-vision");
      const files = await FilesetResolver.forVisionTasks(WASM);
      this.landmarker = await FaceLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: MODEL, delegate: "GPU" },
        runningMode: "VIDEO",
        numFaces: 1,
        outputFaceBlendshapes: true,
        outputFacialTransformationMatrixes: true,
      });
      this.ready = true;
    } catch (e) {
      console.warn("Eye-line tracking unavailable", e);
      this.ready = false;
    }
    return this.ready;
  }

  start(video: HTMLVideoElement) {
    if (!this.ready) return;
    this.raw = [];
    this.t0 = performance.now();
    let base: Pose | null = null;
    this.timer = setInterval(() => {
      if (video.readyState < 2) return;
      const now = performance.now();
      let pose: Pose | null = null;
      try {
        const res = this.landmarker.detectForVideo(video, now);
        const cats = res.faceBlendshapes?.[0]?.categories;
        if (cats) {
          const shapes: Shapes = {};
          for (const c of cats) shapes[c.categoryName] = c.score;
          pose = poseFrom(shapes, res.facialTransformationMatrixes?.[0]?.data);
        }
      } catch { /* skip frame */ }
      const t = (now - this.t0) / 1000;
      this.raw.push({ t, pose });
      if (!base && t > BASELINE_SECS) base = learn(this.raw);
      this.live = { face: !!pose, off: !!(pose && base && isOff(pose, base)) };
    }, 200);
  }

  stop(): GazeSample[] {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    return this.raw.length ? classify(this.raw) : [];
  }

  close() {
    this.stop();
    try { this.landmarker?.close(); } catch { /* ignore */ }
  }
}

function learn(raw: { t: number; pose: Pose | null }[]): Pose | null {
  const ps = raw.filter((r) => r.pose).map((r) => r.pose!);
  if (ps.length < 3) return null;
  return {
    h: median(ps.map((p) => p.h)),
    v: median(ps.map((p) => p.v)),
    yaw: median(ps.map((p) => p.yaw)),
    pitch: median(ps.map((p) => p.pitch)),
  };
}
