// Encodage MP3 hors du fil principal : la page reste utilisable pendant l'export.
import * as lamejs from "@breezystack/lamejs";

const FRAME = 1152;

self.onmessage = ({ data }) => {
  const { id, pcm, sampleRate } = data;
  try {
    const encoder = new lamejs.Mp3Encoder(1, sampleRate, 128);
    const chunks = [];
    const step = FRAME * 200; // environ 5 s d'audio entre deux messages de progression
    for (let i = 0; i < pcm.length; i += FRAME) {
      const out = encoder.encodeBuffer(pcm.subarray(i, Math.min(i + FRAME, pcm.length)));
      if (out.length) chunks.push(new Uint8Array(out));
      if (i % step === 0) self.postMessage({ id, progress: i / pcm.length });
    }
    const end = encoder.flush();
    if (end.length) chunks.push(new Uint8Array(end));
    self.postMessage({ id, blob: new Blob(chunks, { type: "audio/mpeg" }) });
  } catch (err) {
    self.postMessage({ id, error: err?.message || String(err) });
  }
};
