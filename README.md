# Handy Web – Spracherkennung als PWA

Eine **inoffizielle, eigenständige Browser-Adaption** des Gedankens hinter
[cjpais/Handy](https://github.com/cjpais/Handy): Diktat per Taste, lokale
Transkription, keine Cloud. Die App läuft komplett im Browser, ist
installierbar und danach offline nutzbar.

> Hinweis: Handy ist ein Tauri-Desktopprogramm mit Rust/whisper.cpp. Eine
> systemweite Taste oder das Einfügen in fremde Programme ist Browsern
> aus Sicherheitsgründen nicht erlaubt. Die PWA bietet deshalb Hold-to-record
> innerhalb der App sowie Kopieren in die Zwischenablage.

## Loslegen

```bash
cd handy-pwa
python3 serve.py            # http://localhost:8080
```

Danach im Browser öffnen. Beim **ersten Aufruf** lädt die App das
Standardmodell **Cohere Transcribe 2 Nano** automatisch einmal herunter und
legt es in den Cache der PWA. Danach wird ausschließlich aus diesem Cache
gelesen – auch nach Neustart und offline. Der Fortschritt wird angezeigt,
der Download lässt sich abbrechen und in den Einstellungen erneut starten;
nach einem Abbruch startet er nicht von selbst neu.

Größe (je nach Gerät, es wird nur die passende Variante geladen):

| Gerät | Dateien | ca. Download |
|---|---|---|
| Chrome/Edge mit WebGPU | fp16-Encoder + GPU-Decoder + Alignment | 286 MB |
| Browser ohne WebGPU (WASM-Fallback) | fp32-Encoder + ONNX-Decoder + Alignment | 306 MB |

## Installieren

1. Seite öffnen (Chrome/Edge: Install-Icon bzw. Button „Installieren“;
   Firefox Android: Menü → „App installieren“; Safari iOS: Teilen →
   „Zum Home-Bildschirm“).
2. Die App startet als eigenständiges Fenster ohne Browserleiste.
3. Nach dem ersten Modelldownload funktioniert sie vollständig offline.

## Bedienung

- **Aufnahme**: Button gedrückt halten, sprechen, loslassen. Alternativ
  Leertaste halten (oder `Alt+M`, in den Einstellungen wählbar).
- **Antippen** des Buttons startet/stoppt im Umschaltermodus.
- `Esc` verwirft die laufende Aufnahme.
- Das Ergebnis erscheint im Transkriptfeld, wird in die Zwischenablage
  kopiert und im lokalen Verlauf gespeichert (max. 30 Einträge).
- Einstellungen: Sprache (auto oder eine der 14 unterstützten),
  Modus „bereinigt“/„wörtlich“, Tastenbelegung, Modell-Cache verwalten.

## Modellquelle und Cache – genau einmal laden

- Originalmodell: `CohereLabs/cohere-transcribe-2.0-nano` (Apache-2.0).
- Für den Browser verwendet die PWA die im Modelldatasheet verlinkte
  4-Bit-ONNX-Konversion
  [`rjwittams/cohere-transcribe-2-nano-onnx-q4`](https://huggingface.co/rjwittams/cohere-transcribe-2-nano-onnx-q4)
  von Hugging Face (ebenfalls Apache-2.0); das Manifest mit SHA-256-Prüfsummen
  liegt lokal unter `assets/model/manifest.json`.
- `js/vendor/modelstore.js` lädt die benötigten Dateien **einmal** von
  `https://huggingface.co/rjwittams/cohere-transcribe-2-nano-onnx-q4/resolve/main/…`
  und speichert sie im Cache Storage unter `handy-web-model-v1`. Jede Datei
  wird per SHA-256 geprüft. Weitere Starts lesen nur noch aus dem Cache;
  es findet keine automatische Aktualisierung statt.
- Die App-Shell (HTML, CSS, JS, Runtime, Tokenizer, Icons) wird vom Service
  Worker gecacht. ONNX Runtime ist unter `vendor/ort/` gebündelt – es gibt
  zur Laufzeit keine CDN-Abhängigkeit. Die 28 MB große Runtime-WASM-Datei
  liegt dort nur gzip-komprimiert (7 MB) im Repo und wird beim ersten Start
  lokal entpackt; danach nutzt ORT die Bytes direkt.

## Aufbau

```
index.html                 UI
styles.css                 Layout
js/app.js                  App-Logik, Einstellungen, Verlauf, Installation
js/engine.js               Brücke zum Modell-Worker
js/engine_worker.js        Transkription außerhalb des Hauptthreads
js/recorder.js             Mikrofon → 16-kHz-Mono (AudioWorklet)
js/capture-processor.js    AudioWorklet-Prozessor
js/vendor/                 Browser-ASR-Engine (Earshot, Apache-2.0)
  rpc.js                   Aufrufe über postMessage (Earshot, Apache-2.0)
  modelstore.js            Einmaliger Modelldownload in den PWA-Cache
  ort.js                   Lokal gebündeltes ONNX Runtime Web
assets/                    Tokenizer, Mel-Filter, Modellmanifest
vendor/ort/                ONNX Runtime Web 1.31.1 (MIT), WASM gzip-komprimiert
sw.js                      Service Worker (App-Shell)
manifest.webmanifest       Installationsmanifest
icons/                     PWA-Icons (eigenes Motiv)
serve.py                   Lokaler Server mit korrekten MIME-Typen
third_party/               Vollständige Lizenztexte
generate-icons.py          Icon-Generator (Python-Stdlib)
```

## Technik

Die Inferenz läuft über ONNX Runtime Web. WebGPU wird nur dann genutzt, wenn
der Browser beim ersten Start tatsächlich einen Adapter liefert – `navigator.gpu`
allein reicht nicht. Das ist auf vielen Linux-Browsern (ohne Vulkan, Headless
oder mit deaktivierten Flags) nicht der Fall; dort läuft alles über WASM.
Welche Variante aktiv ist, steht in der Modellanzeige (`WebGPU` bzw. `WASM`).
Das gewählte Profil wird zusammen mit dem Modell gespeichert, damit ein später
wechselnder WebGPU-Status keine zweiten Dateien nachlädt.

Die Audio-Features (log-Mel) werden in JavaScript berechnet; Silence-Erkennung
und Wiederholungsschutz stammen von der Engine. Die Engine läuft in einem
eigenen Web Worker, damit Laden und Transkribieren die Oberfläche nicht
blockieren (kein „Seite reagiert nicht“). Es werden keine Audiodaten übertragen.

Voraussetzung: ein aktueller Browser mit WebAssembly, `getUserMedia`,
`DecompressionStream` und Cache Storage. Installierbarkeit setzt HTTPS oder
`localhost` voraus. (`DecompressionStream` gibt es in Chrome/Edge 80+, Firefox
113+ und Safari 16.4+; neu genug für WebGPU ohnehin.)

## Lizenz und Herkunft

- App-Code und UI: eigenständig erstellt; Concept/Historie angelehnt an
  Handy (MIT, © cjpais) – ohne Verwendung von Handy-Logo oder -Branding.
- `js/vendor/{asr,align,gpu_decoder,pass_merge,guard,features,tokenizer,ortlock,rpc}.js`
  und `js/engine_worker.js`:
  [Earshot](https://github.com/rjwittams/earshot), Apache-2.0, © rjwittams.
- `vendor/ort/`: ONNX Runtime Web 1.31.1, MIT, © Microsoft.
- Modellgewichte: CohereLabs, Apache-2.0; ONNX-Konversion: rjwittams,
  Apache-2.0.

Vollständige Texte liegen in `third_party/`. Diese PWA ist nicht mit
cjpais/Handy oder Cohere affiliationiert.
