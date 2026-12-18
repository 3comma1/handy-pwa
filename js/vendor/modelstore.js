// Modell-Cache der Handy-Web-PWA.
//
// Abgeleitet von Earshots modelstore.js (Apache-2.0), aber bewusst vereinfacht:
//   * genau ein Cache-Objekt der PWA (Cache Storage API), kein OPFS-Zwischenspeicher
//   * Dateien kommen ausschliesslich aus der Originalquelle auf Hugging Face
//   * die Modelldateien werden genau einmal geladen; danach kommt everything aus dem Cache
//
// Die Engine (asr.js) importiert fetchCached/pickFiles/pruneStore/storeName von hier.
// Die Dateien selbst liegen im Browsercache unter ihren Original-URLs, versionsmarkiert
// mit der sha256 aus dem Manifest.

export const LANGUAGES = ["ar", "de", "el", "en", "es", "fr", "it", "ja", "ko", "nl", "pl", "pt", "vi", "zh"];
export const CACHE_NAME = "handy-web-model-v1";
export const READY_KEY = "handy-web.model-ready-v1";
export const DEVICE_KEY = "handy-web.device-v1";
export const MODEL_REPO = "rjwittams/cohere-transcribe-2-nano-onnx-q4";
export const HF_BASE = `https://huggingface.co/${MODEL_REPO}/resolve/main/`;
const MODEL_DIR = new URL("../../assets/model/", import.meta.url).href;
const inFlight = new Map();

const filename = (url) => new URL(url, location.href).pathname.split("/").pop();
export const storeName = (url, hash) => `${HF_BASE}${filename(url)}?v=${String(hash).slice(0, 16)}`;
const localUrl = (file) => `${MODEL_DIR}${file}`;

async function loadManifest() {
  const res = await fetch(`${MODEL_DIR}manifest.json`);
  if (!res.ok) throw new Error(`Modell-Manifest nicht lesbar (${res.status})`);
  return res.json();
}

/** Geräteprofil einmalig merken, damit Status, Download und Engine dieselben Dateien meinen. */
function isReady() {
  return typeof localStorage !== "undefined" && !!localStorage.getItem(READY_KEY);
}
function readDeviceProfile() {
  try {
    const p = JSON.parse(localStorage.getItem(DEVICE_KEY));
    return p && typeof p.webgpu === "boolean" ? p : null;
  } catch { return null; }
}
/** Alte Installationen: Profil aus den bereits gecachten Dateien ableiten. */
async function inferDeviceProfile(manifest) {
  const cache = await caches.open(CACHE_NAME);
  const has = async (f) => manifest.files[f] && !!(await cache.match(storeName(localUrl(f), manifest.files[f].sha256)));
  const f16 = !!(await has("encoder-fp16.onnx"));
  return { webgpu: f16 || !!(await has("decoder.bin")), f16 };
}
function adapterFromProfile(profile) {
  return profile?.webgpu ? { features: new Set(profile.f16 ? ["shader-f16"] : []) } : null;
}

/** Welche Dateien dieses Gerät braucht (beim ersten Start festgelegt und danach beibehalten). */
export async function filesForDevice(profileOverride = null) {
  const manifest = await loadManifest();
  let profile = profileOverride ?? readDeviceProfile();
  if (!profile && isReady()) {
    profile = await inferDeviceProfile(manifest);
    localStorage.setItem(DEVICE_KEY, JSON.stringify(profile));
  }
  if (!profile) {
    const adapter = "gpu" in navigator
      ? await navigator.gpu.requestAdapter().catch(() => null)
      : null;
    profile = { webgpu: !!adapter, f16: !!adapter?.features?.has("shader-f16") };
  }
  const pick = pickFiles(manifest, adapterFromProfile(profile), null, null);
  return {
    manifest, files: pick.files, encoderFile: pick.encoderFile,
    decoderDevice: pick.decoderDevice, webgpu: !!profile.webgpu, profile,
  };
}

export function pickFiles(manifest, webgpu, decoderDevice, encoder) {
  const device = webgpu ? "webgpu" : "wasm";
  let dec = decoderDevice || (device === "webgpu" && manifest.files["decoder.bin"] ? "custom" : device);
  if (dec === "custom" && (device !== "webgpu" || !manifest.files["decoder.bin"])) dec = device;
  const f16 = webgpu?.features?.has("shader-f16") && manifest.files["encoder-fp16.onnx"] && encoder !== "fp32";
  const encoderFile = f16 ? "encoder-fp16.onnx" : "encoder.onnx";
  const withData = (f) => (manifest.files[`${f}.data`] ? [f, `${f}.data`] : [f]);
  const files = [
    ...withData(encoderFile),
    ...(dec === "custom" ? ["decoder.bin", "decoder.json"] : withData("decoder.onnx")),
    ...withData("align.onnx"),
  ];
  return { decoderDevice: dec, encoderFile, files };
}

async function sha256Hex(buf) {
  if (!globalThis.crypto?.subtle) return null;
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Status für die UI: was auf diesem Gerät fehlt und wie gross der Download ist. */
export async function modelStatus() {
  const { manifest, files, webgpu, profile } = await filesForDevice();
  const cache = await caches.open(CACHE_NAME);
  const missing = [];
  let bytes = 0;
  for (const f of files) {
    const size = manifest.files[f]?.size || 0;
    bytes += size;
    if (!(await cache.match(storeName(localUrl(f), manifest.files[f]?.sha256 || "")))) missing.push(f);
  }
  return { missing, bytes, files, webgpu, profile, manifest };
}

/** Lädt alle fehlenden Dateien einmal aus der Originalquelle in den PWA-Cache. */
export async function downloadModel(onProgress, signal, profile = null) {
  const { manifest, files, profile: chosen } = await filesForDevice(profile);
  const cache = await caches.open(CACHE_NAME);
  const total = files.reduce((a, f) => a + (manifest.files[f]?.size || 0), 0);
  let done = 0;
  onProgress?.(0, total);
  for (const f of files) {
    const meta = manifest.files[f];
    if (await cache.match(storeName(localUrl(f), meta.sha256 || ""))) {
      done += meta.size || 0;
      onProgress?.(done, total);
      continue;
    }
    if (signal?.aborted) throw new DOMException("Abgebrochen", "AbortError");
    await fetchCached(localUrl(f), meta.sha256, (got) => onProgress?.(done + got, total), signal);
    done += meta.size || 0;
    onProgress?.(done, total);
  }
  localStorage.setItem(READY_KEY, JSON.stringify(files.map((f) => [f, manifest.files[f].sha256])));
  localStorage.setItem(DEVICE_KEY, JSON.stringify(chosen));
  const persist = navigator.storage?.persist?.();
  if (persist) await persist.catch(() => false);
  return { bytes: total, files };
}

export async function deleteModel() {
  localStorage.removeItem(READY_KEY);
  localStorage.removeItem(DEVICE_KEY);
  const ok = await caches.delete(CACHE_NAME);
  return ok;
}

/** Alte Versionen desselben Modells entfernen, aktuelle Dateien behalten. */
export async function pruneStore(keep, _dirUrl) {
  try {
    const cache = await caches.open(CACHE_NAME);
    const keys = await cache.keys();
    for (const request of keys) {
      if (!request.url.startsWith(HF_BASE) || keep.has(request.url)) continue;
      await cache.delete(request);
    }
  } catch { /* Cache API nicht verfügbar */ }
}

/**
 * Eine Modelldatei aus dem Cache liefern oder einmal aus Hugging Face laden.
 * Rückgabe wie bei Earshot: { buf: Uint8Array, source: "cache" | "network" }.
 */
export async function fetchCached(url, hash, onProgress, signal) {
  const file = filename(url);
  const key = storeName(url, hash);
  const cache = await caches.open(CACHE_NAME);
  const hit = await cache.match(key);
  if (hit) {
    const buf = new Uint8Array(await hit.arrayBuffer());
    onProgress?.(buf.length, buf.length);
    return { buf, source: "cache" };
  }
  // Nach dem ersten Download darf die Engine nie wieder ins Netz greifen
  // (z. B. wenn ein WebGPU-Fallback eine nicht gecachte Datei braucht).
  const ready = typeof localStorage !== "undefined" && !!localStorage.getItem(READY_KEY);
  if (ready && !inFlight.has(key))
    throw new Error(`Modelldatei ${file} fehlt im Cache. Bitte das Modell in den Einstellungen neu laden.`);
  if (inFlight.has(key)) {
    const { buf } = await inFlight.get(key);
    onProgress?.(buf.length, buf.length);
    return { buf, source: "network" };
  }
  const job = (async () => {
    let res;
    try {
      res = await fetch(`${HF_BASE}${file}`, { mode: "cors", signal });
    } catch (e) {
      if (e.name === "AbortError" || signal?.aborted) throw new DOMException("Abgebrochen", "AbortError");
      throw new Error(`Originalquelle nicht erreichbar (${new URL(HF_BASE).host}).`);
    }
    if (!res.ok) throw new Error(`Originalquelle meldet ${res.status} ${res.statusText} für ${file}.`);

    const total = Number(res.headers.get("content-length")) || 0;
    const reader = res.body.getReader();
    const parts = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      got += value.length;
      onProgress?.(got, total);
    }
    const buf = new Uint8Array(got);
    let offset = 0;
    for (const part of parts) {
      buf.set(part, offset);
      offset += part.length;
    }
    if (hash) {
      const actual = await sha256Hex(buf.buffer);
      if (actual && actual !== hash) throw new Error(`Prüfsumme von ${file} stimmt nicht.`);
    }
    try {
      await cache.put(key, new Response(buf));
    } catch (e) {
      throw new Error(`Modell konnte nicht im PWA-Cache gespeichert werden: ${e.message}`);
    }
    return { buf, source: "network" };
  })();
  inFlight.set(key, job);
  try {
    return await job;
  } finally {
    inFlight.delete(key);
  }
}
