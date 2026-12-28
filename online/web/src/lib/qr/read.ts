/// <reference types="vite/client" />
// Reads a QR code from a picture: the browser's own reader where it has one, else ours (web/qr-reader,
// rqrr compiled to WebAssembly, loaded only when the camera opens).
import wasm from "./reader.wasm?url";

type Reader = (video: HTMLVideoElement) => Promise<string>;
type Wasm = { memory: WebAssembly.Memory; room(w: number, h: number): number; read(w: number, h: number): number };

export async function reader(): Promise<Reader> {
  const Native = (globalThis as any).BarcodeDetector;
  if (Native && (await Native.getSupportedFormats?.().catch(() => []))?.includes("qr_code")) {
    const d = new Native({ formats: ["qr_code"] });
    return async (video) => (await d.detect(video))[0]?.rawValue ?? "";
  }
  const x = (await WebAssembly.instantiate(await (await fetch(wasm)).arrayBuffer())).instance.exports as unknown as Wasm;
  const canvas = document.createElement("canvas");
  const draw = canvas.getContext("2d", { willReadFrequently: true })!;
  return async (video) => {
    const scale = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight));
    const w = Math.round(video.videoWidth * scale), h = Math.round(video.videoHeight * scale);
    if (!w || !h) return "";
    canvas.width = w; canvas.height = h;
    draw.drawImage(video, 0, 0, w, h);
    const rgba = draw.getImageData(0, 0, w, h).data;
    const at = x.room(w, h), grey = new Uint8Array(x.memory.buffer, at, w * h);
    for (let i = 0; i < grey.length; i++) grey[i] = (rgba[i * 4] * 77 + rgba[i * 4 + 1] * 150 + rgba[i * 4 + 2] * 29) >> 8;
    const n = x.read(w, h);
    return n ? new TextDecoder().decode(new Uint8Array(x.memory.buffer, at, n)) : "";
  };
}
