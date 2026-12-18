# Hinweise zu Drittanbietern

Diese PWA enthält folgenden Code und folgende Daten aus Drittanbieterprojekten:

| Komponente | Version / Quelle | Lizenz | Verwendung |
|---|---|---|---|
| Earshot | `rjwittams/earshot`, Stand 2026-12 | Apache-2.0 | `js/vendor/asr.js`, `align.js`, `gpu_decoder.js`, `pass_merge.js`, `guard.js`, `features.js`, `tokenizer.js`, `ortlock.js`, `rpc.js`, `js/engine_worker.js`; Tokenizer-/Mel-Assets |
| Cohere Transcribe 2 Nano | `CohereLabs/cohere-transcribe-2.0-nano` | Apache-2.0 | Modellgewichte (Originalmodell) |
| Nano 4-Bit-ONNX-Konversion | `rjwittams/cohere-transcribe-2-nano-onnx-q4` | Apache-2.0 | Browser-Bytefile, Manifest mit SHA-256 |
| ONNX Runtime Web | 1.31.1 (`onnxruntime-web`) | MIT | `vendor/ort/*`; die WASM-Datei liegt dort gzip-komprimiert und wird unverändert zur Laufzeit entpackt |
| Handy | `cjpais/Handy` | MIT | Idee/Vorbild; kein Code und keine Branding-Assets übernommen |

Lizenztexte:

- `third_party/apache-2.0.txt` – Apache License 2.0 (Earshot, Cohere, Konversion)
- `third_party/earshot-LICENSE.txt` – Apache License 2.0 (Originaldatei aus Earshot)
- `third_party/onnxruntime-MIT.txt` – MIT License (ONNX Runtime)

Die Modellarbeiten von `rjwittams` werden davon ausgehend im Cache der PWA
gespeichert; es findet keine Veränderung der Gewichte statt.
