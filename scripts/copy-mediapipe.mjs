// Serve MediaPipe's WebAssembly files from our own site (public/mediapipe), so
// eye-line tracking doesn't depend on a third-party CDN.
import { cpSync, existsSync, mkdirSync } from "node:fs";
const src = "node_modules/@mediapipe/tasks-vision/wasm";
if (existsSync(src)) {
  mkdirSync("public/mediapipe", { recursive: true });
  for (const f of ["vision_wasm_internal.js", "vision_wasm_internal.wasm", "vision_wasm_module_internal.js", "vision_wasm_module_internal.wasm"]) {
    if (existsSync(`${src}/${f}`)) cpSync(`${src}/${f}`, `public/mediapipe/${f}`);
  }
}
