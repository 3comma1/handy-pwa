// Mikrofonaufnahme für die PWA: AudioWorklet → 16-kHz-Mono-Float32Array.
// Alles bleibt im Browser; es wird nichts an einen Server geschickt.
import { SAMPLE_RATE } from "./vendor/features.js";

const MAX_SECONDS = 300;

function resample(input, fromRate, toRate) {
  if (fromRate === toRate) return input;
  const ratio = fromRate / toRate;
  const n = Math.max(1, Math.floor(input.length / ratio));
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * ratio;
    const a = Math.floor(p);
    const b = Math.min(a + 1, input.length - 1);
    const f = p - a;
    out[i] = input[a] * (1 - f) + input[b] * f;
  }
  return out;
}

export class Recorder {
  constructor({ onLevel } = {}) {
    this.onLevel = onLevel;
    this.chunks = [];
    this.stream = null;
    this.ctx = null;
    this.node = null;
    this.silent = null;
  }

  get active() { return !!this.stream; }

  async start() {
    if (this.active) return;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("Dieser Browser unterstützt keine Mikrofonaufnahme.");
    this.chunks = [];
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: false,
    });
    try {
      this.ctx = new AudioContext({ latencyHint: "interactive" });
      await this.ctx.audioWorklet.addModule(new URL("./capture-processor.js", import.meta.url));
      const source = this.ctx.createMediaStreamSource(this.stream);
      this.node = new AudioWorkletNode(this.ctx, "handy-capture", { numberOfOutputs: 1 });
      // Ein stummer Pfad zum Destination hält den Worklet am Laufen.
      this.silent = this.ctx.createGain();
      this.silent.gain.value = 0;
      this.node.connect(this.silent).connect(this.ctx.destination);
      this.node.port.onmessage = (e) => {
        const block = e.data;
        this.chunks.push(block);
        let sum = 0;
        for (let i = 0; i < block.length; i++) sum += block[i] * block[i];
        this.onLevel?.(Math.min(1, Math.sqrt(sum / block.length) * 6));
        const seconds = this.ctx.currentTime;
        if (seconds > MAX_SECONDS) this.onLevel?.(-1); // Signal für das UI: automatisch stoppen
      };
      source.connect(this.node);
      await this.ctx.resume();
    } catch (e) {
      this.cleanup();
      throw e;
    }
  }

  async stop() {
    if (!this.active) return new Float32Array(0);
    const rate = this.ctx.sampleRate;
    const parts = this.chunks;
    this.chunks = [];
    this.cleanup();
    let length = 0;
    for (const p of parts) length += p.length;
    const raw = new Float32Array(length);
    let at = 0;
    for (const p of parts) {
      raw.set(p, at);
      at += p.length;
    }
    if (!raw.length) return new Float32Array(0);
    return resample(raw.subarray(0, Math.min(raw.length, rate * MAX_SECONDS)), rate, SAMPLE_RATE);
  }

  cancel() {
    this.chunks = [];
    this.cleanup();
  }

  cleanup() {
    try { this.node?.port.close(); } catch { /* egal */ }
    try { this.node?.disconnect(); } catch { /* egal */ }
    try { this.silent?.disconnect(); } catch { /* egal */ }
    try { this.ctx?.close(); } catch { /* egal */ }
    try { this.stream?.getTracks().forEach((t) => t.stop()); } catch { /* egal */ }
    this.stream = null;
    this.ctx = null;
    this.node = null;
    this.silent = null;
  }
}
