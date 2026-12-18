// AudioWorklet: Mikrofonblöcke als Mono-Float32Array an die Seite schicken.
class HandyCapture extends AudioWorkletProcessor {
  process(inputs) {
    const input = inputs[0];
    if (input && input.length) {
      const n = input[0].length;
      const mono = new Float32Array(n);
      for (let c = 0; c < input.length; c++) {
        for (let i = 0; i < n; i++) mono[i] += input[c][i] / input.length;
      }
      this.port.postMessage(mono, [mono.buffer]);
    }
    return true;
  }
}
registerProcessor("handy-capture", HandyCapture);
