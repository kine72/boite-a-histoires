// Sauvegarde automatique du brouillon dans IndexedDB, sur cet appareil uniquement.
// IndexedDB stocke les File et Blob tels quels : images, audios et voix Piper survivent à un rechargement.
const DB_NAME = "atelier-histoires";
const STORE = "brouillon";
const KEY = "courant";

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run(mode, action) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = action(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("Sauvegarde annulée."));
    });
  } finally {
    db.close();
  }
}

// Copie sans les URL blob:, qui ne valent que pour la page en cours.
function strip(value) {
  if (value instanceof Blob || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(strip);
  const out = {};
  for (const [k, v] of Object.entries(value)) if (k !== "url") out[k] = strip(v);
  return out;
}

// Recrée les URL d'aperçu des images ; celles des audios sont créées à l'affichage.
function revive(value) {
  if (value instanceof Blob || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(revive);
  for (const k of Object.keys(value)) value[k] = revive(value[k]);
  if (value.blob instanceof Blob) value.url = URL.createObjectURL(value.blob);
  return value;
}

export const saveDraft = data => run("readwrite", store => store.put({ savedAt: Date.now(), data: strip(data) }, KEY));
export const clearDraft = () => run("readwrite", store => store.delete(KEY));
export async function loadDraft() {
  const record = await run("readonly", store => store.get(KEY));
  return record ? { savedAt: record.savedAt, data: revive(record.data) } : null;
}
