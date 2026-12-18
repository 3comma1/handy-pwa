// Modell-Worker: Transkription läuft hier, nicht im Hauptthread der Seite.
// Dadurch bleiben UI, Buttons und Fortschrittsanzeige auch bei WASM-Inferenz reaktionsfähig.
// RPC-Muster und Transcriber stammen aus Earshot (Apache-2.0).
import { Transcriber } from "./vendor/asr.js";
import { serve } from "./vendor/rpc.js";

class HandyHost {
  speech = null;

  ping() { return true; }

  async gpu() {
    return !!(globalThis.navigator?.gpu && await navigator.gpu.requestAdapter().catch(() => null));
  }

  async loadSpeech(options) {
    this.speech = await Transcriber.load(options);
    return {
      device: this.speech.device,
      decoderDevice: this.speech.decoderDevice,
      encoderFile: this.speech.encoderFile,
      customDecoder: !!this.speech.gpuDecoder,
      source: this.speech.source,
      loadMs: this.speech.loadMs,
      initMs: this.speech.initMs,
    };
  }

  transcribe(audio, options) {
    if (!this.speech) throw new Error("Sprachmodell ist nicht geladen.");
    return this.speech.transcribe(audio, options);
  }
}

serve(self, new HandyHost());
