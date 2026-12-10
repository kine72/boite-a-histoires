// Conversion audio : décodage, coupe, passage en mono 44,1 kHz, puis encodage MP3 128 kbit/s dans un worker.
const RATE = 44100;
const BIG_FILE = 100 * 1024 * 1024;

let worker = null;
let nextId = 0;
const pending = new Map();

function getWorker() {
  if (!worker) {
    worker = new Worker(new URL("./mp3-worker.js", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }) => {
      const job = pending.get(data.id);
      if (!job) return;
      if ("progress" in data) { job.onProgress(data.progress); return; }
      pending.delete(data.id);
      if (data.error) job.reject(new Error(data.error));
      else job.resolve(data.blob);
    };
    worker.onerror = event => {
      for (const job of pending.values()) job.reject(new Error(event.message || "Le module d'encodage MP3 s'est arrêté."));
      pending.clear();
      worker = null;
    };
  }
  return worker;
}

function encodeInWorker(pcm, onProgress) {
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { resolve, reject, onProgress });
    getWorker().postMessage({ id, pcm, sampleRate: RATE }, [pcm.buffer]);
  });
}

// Rend la main au navigateur pendant les longues boucles (scheduler.yield, sinon setTimeout).
const yieldToMain = () => globalThis.scheduler?.yield ? globalThis.scheduler.yield() : new Promise(r => setTimeout(r, 0));

// Mono 16 bits directement depuis le buffer décodé : pas de second rendu en mémoire.
async function toMonoPcm(decoded, start, end) {
  const from = Math.floor(start * decoded.sampleRate);
  const length = Math.max(0, Math.floor(end * decoded.sampleRate) - from);
  const channels = Array.from({ length: decoded.numberOfChannels }, (_, c) => decoded.getChannelData(c));
  const pcm = new Int16Array(length);
  const n = channels.length;
  const slice = RATE * 5;
  for (let i = 0; i < length; i += slice) {
    const stop = Math.min(length, i + slice);
    for (let j = i; j < stop; j++) {
      let sum = 0;
      for (let c = 0; c < n; c++) sum += channels[c][from + j];
      const v = Math.round((sum / n) * 32767);
      pcm[j] = v > 32767 ? 32767 : v < -32768 ? -32768 : v;
    }
    await yieldToMain();
  }
  return pcm;
}

async function encodeMp3(file, trimStart, trimEnd, onProgress) {
  const raw = await file.arrayBuffer();
  // Un contexte hors ligne à 44,1 kHz : le décodeur rééchantillonne directement au bon taux.
  let decoded = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(raw);
  const start = Math.min(decoded.duration, Math.max(0, trimStart));
  const end = Math.max(start, decoded.duration - Math.max(0, trimEnd));
  if (end - start < 0.15) throw new Error("la coupe retire presque tout l'audio (durée : " + decoded.duration.toFixed(1) + " s)");
  const pcm = await toMonoPcm(decoded, start, end);
  decoded = null; // libère le buffer décodé avant l'encodage
  return encodeInWorker(pcm, onProgress);
}

// Cache : un même fichier avec la même coupe n'est encodé qu'une fois (aperçu puis export).
const cache = new WeakMap();
export function convertAudio(file, { trimStart = 0, trimEnd = 0, onProgress = () => {} } = {}) {
  let byTrim = cache.get(file);
  if (!byTrim) cache.set(file, (byTrim = new Map()));
  const key = trimStart + "|" + trimEnd;
  if (!byTrim.has(key)) {
    const job = encodeMp3(file, trimStart, trimEnd, onProgress);
    byTrim.set(key, job);
    job.catch(() => byTrim.delete(key)); // une erreur n'est pas mise en cache
  }
  return byTrim.get(key);
}

export const isBigAudio = file => file?.size > BIG_FILE;
