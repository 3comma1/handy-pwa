// ONNX Runtime Web (lokal gebündelt) + Earshots WebGPU-Pass-Merge-Shim.
// Die Dateien liegen unter vendor/ort/, damit die PWA nach der Installation
// keine CDN-Verbindung braucht. Ein Thread ist bewusst eingestellt: so
// funktioniert die WASM-Fallback-Variante auch ohne COOP/COEP-Header.
import * as ort from "../../vendor/ort/ort.webgpu.min.mjs";
export * from "../../vendor/ort/ort.webgpu.min.mjs";
import { installPassMerge } from "./pass_merge.js";

ort.env.wasm.wasmPaths = new URL("../../vendor/ort/", import.meta.url).href;
ort.env.wasm.numThreads = 1;
installPassMerge();
