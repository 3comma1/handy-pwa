import { openSpeech, own } from "./engine.js";
import { Recorder } from "./recorder.js";
import {
  READY_KEY, CACHE_NAME, modelStatus, downloadModel, deleteModel,
} from "./vendor/modelstore.js";

const $ = (id) => document.getElementById(id);
const ui = {
  install: $("installBtn"), settings: $("settingsBtn"),
  dot: $("modelDot"), modelTitle: $("modelTitle"), modelDetails: $("modelDetails"),
  badge: $("modelBadge"), progressBox: $("modelProgressBox"), bar: $("modelBar"),
  progress: $("modelProgress"), downloadBtn: $("downloadBtn"), cancelBtn: $("cancelBtn"),
  status: $("status"), record: $("recordBtn"), recordLabel: $("recordLabel"),
  meter: $("meterFill"), timer: $("timer"), hint: $("hint"), hotkeyHint: $("hotkeyHint"),
  result: $("result"), copy: $("copyBtn"), history: $("historyList"), clearHistory: $("clearHistoryBtn"),
  dialog: $("settingsDialog"), language: $("languageSelect"), mode: $("modeSelect"), hotkey: $("hotkeySelect"),
  redownload: $("redownloadBtn"), deleteModel: $("deleteModelBtn"), storage: $("storageInfo"), toast: $("toast"),
};

const SETTINGS_KEY = "handy-web.settings.v1";
const HISTORY_KEY = "handy-web.history.v1";
const defaults = { language: "", mode: "clean", hotkey: "space" };
let settings = { ...defaults, ...readJSON(SETTINGS_KEY, {}) };
let history = readJSON(HISTORY_KEY, []);
let transcriber = null;
let recorder = new Recorder({ onLevel: onLevel });
let recording = false;
let starting = false;
let startPromise = null;
let toggled = false;
let pointerHeld = false;
let keyHeld = false;
let stopWhenReady = false;
let cancelWhenReady = false;
let autoDownloadAttempted = false;
let pressStart = 0;
let startedAt = 0;
let timerId = null;
let downloadController = null;
let deviceProfile = null;
let toastId = null;
let deferredPrompt = null;

function readJSON(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function fmtBytes(b) {
  if (!b) return "0 MB";
  return b >= 1e9 ? `${(b / 1e9).toFixed(2)} GB` : `${Math.round(b / 1e6)} MB`;
}
function toast(message) {
  ui.toast.textContent = message;
  ui.toast.classList.add("show");
  clearTimeout(toastId);
  toastId = setTimeout(() => ui.toast.classList.remove("show"), 3800);
}
function setStatus(text) { ui.status.textContent = text; }
/** Record-Button immer konsistent zurücksetzen – auch bei Fehlern oder Modellwechsel. */
function resetRecordButton(label = "Aufnahme starten") {
  ui.record.classList.remove("recording");
  ui.record.disabled = true;
  ui.recordLabel.textContent = label;
  ui.meter.style.width = "0%";
  clearInterval(timerId);
}
function onLevel(value) {
  if (value < 0) {
    // 5-Minuten-Grenze: laufende Aufnahme normal abschliessen, Start noch in der Schwebe stoppen.
    if (recording) endRecording();
    else if (starting) stopWhenReady = true;
    return;
  }
  ui.meter.style.width = `${Math.round(value * 100)}%`;
}
function updateTimer() {
  const s = Math.floor((performance.now() - startedAt) / 1000);
  ui.timer.textContent = `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/* ---------- Modellstatus & einmaliger Download ---------- */

function showModel(state, detail, error) {
  ui.dot.className = "model-dot" + (state === "ready" ? " ok" : state === "error" ? " error" :
    ["downloading", "checking"].includes(state) ? " busy" : "");
  const titles = {
    checking: "Sprachmodell wird geprüft …",
    missing: "Sprachmodell fehlt noch",
    downloading: "Sprachmodell wird heruntergeladen …",
    ready: "Sprachmodell bereit",
    error: "Modell nicht verfügbar",
  };
  ui.modelTitle.textContent = titles[state] || state;
  ui.badge.textContent = { ready: "offline", missing: "Download nötig", downloading: "lokal", error: "Fehler" }[state] || "–";
  ui.modelDetails.textContent = error || detail || "Cohere Transcribe 2 Nano · 4-Bit-ONNX";
  ui.downloadBtn.hidden = state !== "missing";
  ui.cancelBtn.hidden = state !== "downloading";
  ui.progressBox.hidden = state !== "downloading";
}

function progress(got, total) {
  ui.bar.style.width = `${total ? Math.min(100, (got / total) * 100) : 0}%`;
  ui.progress.textContent = `${fmtBytes(got)} / ${fmtBytes(total)}`;
}

async function refreshModel() {
  showModel("checking");
  try {
    const status = await modelStatus();
    deviceProfile = status.profile ?? null;
    const detail = `Cohere Transcribe 2 Nano · 4-Bit-ONNX · ${fmtBytes(status.bytes)} · ${status.webgpu ? "WebGPU" : "WASM"}`;
    if (status.missing.length) {
      showModel("missing", `${detail} · ${status.missing.length} Dateien fehlen`);
      resetRecordButton("Modell fehlt");
      // Beim ersten Aufruf genau einmal automatisch aus der Originalquelle laden.
      // Nach Abbruch oder Löschen gibt es keinen stillen Neustart – das löst nur der Nutzer aus.
      if (!localStorage.getItem(READY_KEY) && !downloadController && !autoDownloadAttempted) {
        autoDownloadAttempted = true;
        startDownload(deviceProfile);
      }
      return;
    }
    showModel("ready", detail);
    await loadEngine();
  } catch (e) {
    showModel("error", null, e.message);
    resetRecordButton("Modell nicht verfügbar");
    console.error(e);
  }
}

async function startDownload(profile = deviceProfile) {
  if (downloadController) return;
  downloadController = new AbortController();
  showModel("downloading");
  progress(0, 0);
  setStatus("Modell wird geladen – bitte warten");
  try {
    await downloadModel(progress, downloadController.signal, profile);
    downloadController = null;
    toast("Modell im PWA-Cache gespeichert. Ab jetzt offline verfügbar.");
    await refreshModel();
  } catch (e) {
    downloadController = null;
    if (e.name === "AbortError") {
      toast("Download abgebrochen. Er kann jederzeit neu gestartet werden.");
      await refreshModel();
    } else {
      showModel("error", null, e.message);
      setStatus("Modell-Download fehlgeschlagen");
      console.error(e);
    }
  }
}

async function loadEngine() {
  if (transcriber) return;
  resetRecordButton("Modell wird vorbereitet …");
  setStatus("Modell wird vorbereitet …");
  try {
    transcriber = await openSpeech({
      base: new URL("../", import.meta.url).href,
      dir: new URL("../assets/model/", import.meta.url).href,
      device: "auto",
      gpuProfile: deviceProfile,
    });
    ui.record.disabled = false;
    ui.recordLabel.textContent = "Aufnahme starten";
    setStatus("Bereit");
  } catch (e) {
    showModel("error", null, `Engine konnte nicht starten: ${e.message}`);
    resetRecordButton("Engine nicht verfügbar");
    setStatus("Modell konnte nicht geladen werden");
    console.error(e);
  }
}

/* ---------- Aufnahme & Transkription ---------- */

/** Einpressen abschliessen – auch dann, wenn das Mikrofon noch startet. */
function finishPress(heldMs) {
  if (starting) {
    // Label während des Mikrofonstarts nicht überschreiben; erst wenn wirklich
    // aufgenommen wird, schaltet beginRecording() auf den finalen Text um.
    if (heldMs < 260) toggled = true;
    else stopWhenReady = true;
    return;
  }
  if (!recording || toggled) return;
  if (heldMs < 260) {
    toggled = true;
    ui.recordLabel.textContent = "Aufnahme läuft – antippen zum Stoppen";
  } else {
    endRecording();
  }
}

async function beginRecording() {
  if (!transcriber || recording || starting) return;
  toggled = false;
  stopWhenReady = false;
  cancelWhenReady = false;
  starting = true;
  pressStart = performance.now();
  // Sofort rote Rückmeldung – auch wenn das Mikrofon noch eine Weile braucht.
  ui.record.classList.add("recording");
  ui.recordLabel.textContent = "Mikrofon wird gestartet …";
  setStatus("Mikrofon wird gestartet …");
  startPromise = (async () => {
    try {
      await recorder.start();
    } catch (e) {
      starting = false;
      startPromise = null;
      pointerHeld = false;
      keyHeld = false;
      toggled = false;
      stopWhenReady = false;
      cancelWhenReady = false;
      ui.record.classList.remove("recording");
      ui.recordLabel.textContent = "Aufnahme starten";
      toast(`Mikrofon nicht verfügbar: ${e.message}`);
      setStatus("Mikrofonfehler");
      console.error(e);
      return;
    }
    starting = false;
    if (cancelWhenReady) {
      cancelWhenReady = false;
      stopWhenReady = false;
      recorder.cancel();
      ui.record.classList.remove("recording");
      ui.recordLabel.textContent = "Aufnahme starten";
      setStatus("Aufnahme verworfen");
      startPromise = null;
      return;
    }
    recording = true;
    startedAt = performance.now();
    timerId = setInterval(updateTimer, 200);
    ui.recordLabel.textContent = toggled
      ? "Aufnahme läuft – antippen zum Stoppen"
      : "Aufnahme läuft – loslassen zum Transkribieren";
    setStatus("Ich höre zu …");
    ui.meter.style.width = "0%";
    startPromise = null;
    if (stopWhenReady) {
      stopWhenReady = false;
      await endRecording();
    }
  })();
  await startPromise;
}

async function endRecording(cancel = false) {
  if (starting) {
    if (cancel) cancelWhenReady = true;
    else stopWhenReady = true;
    return;
  }
  if (!recording) return;
  recording = false;
  toggled = false;
  clearInterval(timerId);
  ui.record.classList.remove("recording");
  ui.meter.style.width = "0%";
  ui.recordLabel.textContent = "Aufnahme starten";
  const audio = await recorder.stop();
  if (cancel) { setStatus("Aufnahme verworfen"); return; }
  if (audio.length < 1600) { setStatus("Zu kurz – bitte erneut sprechen"); return; }
  setStatus("Text wird erkannt …");
  try {
    const segments = await transcriber.transcribe(own(audio), {
      language: settings.language || null,
      mode: settings.mode,
      timestamps: false,
    });
    const text = segments.map((s) => s.text).join(" ").replace(/\s+/g, " ").trim();
    if (!text) { setStatus("Nichts erkannt"); return; }
    ui.result.value = text;
    ui.copy.disabled = false;
    addHistory(text);
    setStatus("Fertig");
    try {
      await navigator.clipboard.writeText(text);
      toast("Transkript in die Zwischenablage kopiert.");
    } catch { /* Kopieren bleibt über den Button möglich */ }
  } catch (e) {
    setStatus("Transkription fehlgeschlagen");
    toast(e.message);
    console.error(e);
  }
}

function addHistory(text) {
  history.unshift({ text, ts: Date.now() });
  history = history.slice(0, 30);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
  renderHistory();
}
function renderHistory() {
  ui.history.replaceChildren();
  if (!history.length) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = "Noch keine Aufnahmen.";
    ui.history.append(li);
    return;
  }
  for (const item of history) {
    const li = document.createElement("li");
    const time = document.createElement("time");
    time.textContent = new Date(item.ts).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
    const span = document.createElement("span");
    span.textContent = item.text;
    li.append(time, span);
    li.onclick = () => {
      ui.result.value = item.text;
      ui.copy.disabled = false;
      navigator.clipboard?.writeText(item.text).then(() => toast("Text kopiert.")).catch(() => {});
    };
    ui.history.append(li);
  }
}

/* ---------- Einstellungen, Tasten, Installation ---------- */

function applySettings() {
  ui.language.value = settings.language;
  ui.mode.value = settings.mode;
  ui.hotkey.value = settings.hotkey;
  const hints = {
    space: "Leertaste halten",
    altm: "Alt + M halten",
    button: "Button antippen: starten / stoppen",
  };
  ui.hotkeyHint.textContent = hints[settings.hotkey];
  ui.hint.textContent = settings.hotkey === "button"
    ? "Button antippen zum Starten und erneut antippen zum Stoppen."
    : "Taste halten, sprechen, loslassen – der Text erscheint unten.";
}
function saveSettings() {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  applySettings();
}
function matchesHotkey(e) {
  if (settings.hotkey === "space") return e.code === "Space" && !e.altKey && !e.ctrlKey && !e.metaKey;
  if (settings.hotkey === "altm") return e.code === "KeyM" && e.altKey && !e.ctrlKey && !e.metaKey;
  return false;
}
const editable = (node) => node && (node.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(node.tagName));

function bind() {
  ui.settings.onclick = () => { refreshStorageInfo(); ui.dialog.showModal(); };
  ui.downloadBtn.onclick = startDownload;
  ui.cancelBtn.onclick = () => downloadController?.abort();
  ui.copy.onclick = async () => {
    try { await navigator.clipboard.writeText(ui.result.value); toast("Text kopiert."); }
    catch { toast("Kopieren nicht erlaubt – bitte Text markieren."); }
  };
  ui.clearHistory.onclick = () => {
    history = [];
    localStorage.setItem(HISTORY_KEY, "[]");
    renderHistory();
  };
  ui.language.onchange = () => { settings.language = ui.language.value; saveSettings(); };
  ui.mode.onchange = () => { settings.mode = ui.mode.value; saveSettings(); };
  ui.hotkey.onchange = () => { settings.hotkey = ui.hotkey.value; saveSettings(); };
  ui.redownload.onclick = async () => {
    ui.dialog.close();
    await deleteModel();
    transcriber = null;
    resetRecordButton("Modell wird geladen …");
    await refreshModel();
    startDownload();
  };
  ui.deleteModel.onclick = async () => {
    await deleteModel();
    transcriber = null;
    resetRecordButton("Modell wird geladen …");
    ui.dialog.close();
    await refreshModel();
    toast("Modell aus dem Cache gelöscht.");
  };

  // Button: kurz antippen = Umschalter, länger halten = Hold-to-record.
  ui.record.addEventListener("pointerdown", (e) => {
    if (e.button && e.pointerType === "mouse") return;
    pointerHeld = true;
    if (recording && toggled) {
      toggled = false;
      endRecording();
      return;
    }
    if (starting) return; // erster Druck startet bereits; den Zeitpunkt nicht überschreiben
    pressStart = performance.now();
    beginRecording();
  });
  ui.record.addEventListener("pointerup", () => {
    if (!pointerHeld) return;
    pointerHeld = false;
    finishPress(performance.now() - pressStart);
  });
  ui.record.addEventListener("pointercancel", () => {
    pointerHeld = false;
    if (starting) cancelWhenReady = true;
    else if (recording) endRecording(true);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && (recording || starting)) {
      e.preventDefault();
      if (starting) cancelWhenReady = true;
      else endRecording(true);
      return;
    }
    if (settings.hotkey === "button" || editable(e.target) || ui.dialog.open) return;
    if (matchesHotkey(e)) {
      e.preventDefault();
      if (e.repeat) return;
      keyHeld = true;
      pressStart = performance.now();
      beginRecording();
    }
  });
  document.addEventListener("keyup", (e) => {
    if (settings.hotkey === "button" || ui.dialog.open || !matchesHotkey(e)) return;
    if (!keyHeld) return;
    e.preventDefault();
    keyHeld = false;
    finishPress(performance.now() - pressStart);
  });

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e;
    ui.install.hidden = false;
  });
  ui.install.onclick = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    ui.install.hidden = true;
  };
  window.addEventListener("appinstalled", () => { ui.install.hidden = true; });
}

async function refreshStorageInfo() {
  const estimate = navigator.storage?.estimate?.();
  const persisted = navigator.storage?.persisted?.();
  const est = estimate ? await estimate.catch(() => null) : null;
  const kept = persisted ? await persisted.catch(() => false) : false;
  ui.storage.textContent = est?.usage
    ? `Lokal belegt: ${fmtBytes(est.usage)} · Cache: ${CACHE_NAME} · ${kept ? "Speicher dauerhaft geschützt" : "Browser kann bei Speichermangel aufräumen"}`
    : `Cache: ${CACHE_NAME}`;
}

async function main() {
  applySettings();
  renderHistory();
  bind();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(console.error);
  await refreshModel();
}

main();
