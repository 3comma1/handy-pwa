// Brücke zur Engine. Die Modelle laufen bevorzugt in einem Dedicated Worker;
// nur wenn dieser gar nicht startet, wird auf den Seiten-Thread zurückgefallen.
// Das verhindert „Seite reagiert nicht“, besonders beim WASM-Fallback.
import { connect, own } from "./vendor/rpc.js";

const abs = (url) => new URL(url, location.href).href;

class PageHost {
  where = "page";
  speech = null;

  async loadSpeech(options) {
    const { Transcriber } = await import("./vendor/asr.js");
    this.speech = await Transcriber.load(options);
    return { device: this.speech.device, decoderDevice: this.speech.decoderDevice };
  }

  transcribe(audio, options) {
    if (!this.speech) throw new Error("Sprachmodell ist nicht geladen.");
    return this.speech.transcribe(audio, options);
  }
}

/** Modellhost öffnen; liefert ein Objekt mit loadSpeech()/transcribe(). */
export async function openSpeech(options = {}) {
  const prepared = { ...options, base: abs(options.base ?? "./") };
  if (options.dir) prepared.dir = abs(options.dir);

  if (!globalThis.Worker) {
    const page = new PageHost();
    await page.loadSpeech(prepared);
    return page;
  }

  let worker = null;
  try {
    worker = new Worker(new URL("./engine_worker.js", import.meta.url), { type: "module" });
    const failed = new Promise((_, reject) => {
      worker.addEventListener("error", (e) => reject(new Error(e.message || "Der Modell-Worker konnte nicht starten.")), { once: true });
    });
    const host = connect(worker);
    // Kein WebGPU-Paritätscheck wie bei Earshot: lieber WASM im Worker als ein blockierender Hauptthread.
    await Promise.race([host.ping(), failed]);
    await Promise.race([host.loadSpeech(prepared), failed]);
    return host;
  } catch (e) {
    console.info("Modelle laufen ausnahmsweise auf der Seite:", e.message);
    worker?.terminate();
    const page = new PageHost();
    await page.loadSpeech(prepared);
    return page;
  }
}

/** Audio ohne unnötige Kopie über die Worker-Grenze schicken. */
export { own };
