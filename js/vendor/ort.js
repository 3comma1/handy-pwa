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

const WASM_GZ = new URL("../../vendor/ort/ort-wasm-simd-threaded.asyncify.wasm.gz", import.meta.url);
let wasmReady = null;

/**
 * Die 28 MB große WASM-Datei liegt nur gzip-komprimiert (7 MB) im Repo.
 * Sie wird einmalig dekomprimiert und als wasmBinary an ONNX Runtime gegeben;
 * damit lädt ORT weder die .wasm-Datei noch eine zweite Variante aus dem Netz.
 * Gilt für WASM- und WebGPU-Execution-Provider gleichermaßen.
 */
export function ensureOrtWasm() {
  if (!wasmReady) {
    wasmReady = (async () => {
      if (ort.env.wasm.wasmBinary) return;
      const res = await fetch(WASM_GZ);
      if (!res.ok) throw new Error(`ONNX-Runtime-WASM fehlt (HTTP ${res.status}).`);
      let bytes = await res.arrayBuffer();
      const head = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
      // Einige Hosts dekomprimieren .gz bereits selbst – dann die Bytes direkt nehmen.
      if (head.length === 2 && head[0] === 0x1f && head[1] === 0x8b) {
        if (typeof DecompressionStream === "undefined")
          throw new Error("Die komprimierte ONNX Runtime benötigt DecompressionStream.");
        bytes = await new Response(
          new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")),
        ).arrayBuffer();
      }
      ort.env.wasm.wasmBinary = bytes;
    })().catch((e) => {
      wasmReady = null;
      throw e;
    });
  }
  return wasmReady;
}
