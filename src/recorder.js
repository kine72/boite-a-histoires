// Enregistrement au micro : fenêtre « Enregistrer / Arrêter / Réécouter / Recommencer / Garder ».
// Le son est gardé tel que le navigateur l'enregistre (WebM ou MP4) ; il est converti en MP3
// à l'export, comme les fichiers importés et les voix Piper.
const MAX_SECONDS = 60 * 60; // garde-fou : une heure au plus

const fmt = s => Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");

function pickMime() {
  if (typeof MediaRecorder === "undefined") return null;
  for (const t of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"]) {
    if (MediaRecorder.isTypeSupported?.(t)) return t;
  }
  return "";
}

export const canRecord = () => Boolean(navigator.mediaDevices?.getUserMedia) && pickMime() !== null && window.isSecureContext;

function micError(err) {
  if (err?.name === "NotAllowedError" || err?.name === "SecurityError") return "Le micro est refusé. Autorisez-le dans la barre d'adresse du navigateur (icône de cadenas ou de micro), puis réessayez.";
  if (err?.name === "NotFoundError" || err?.name === "OverconstrainedError") return "Aucun micro n'a été trouvé sur cet appareil.";
  if (err?.name === "NotReadableError") return "Le micro est déjà utilisé par une autre application. Fermez-la, puis réessayez.";
  return "Le micro n'a pas pu démarrer (" + (err?.message || "erreur inconnue") + ").";
}

// Ouvre la fenêtre d'enregistrement. Renvoie un File, ou null si la personne annule.
export function recordVoice({ what, hint = "" }) {
  return new Promise(resolve => {
    const dlg = document.createElement("dialog");
    dlg.className = "recorder";
    dlg.innerHTML = `
      <h2>Enregistrer ${what}</h2>
      <p class="hint">${hint || "Parlez près du micro, dans une pièce calme."}</p>
      <div class="rec-zone">
        <span class="rec-dot" aria-hidden="true"></span>
        <span class="rec-time" aria-live="off">0:00</span>
        <span class="rec-state" role="status">Prêt.</span>
      </div>
      <audio class="rec-audio" controls hidden></audio>
      <div class="rec-buttons">
        <button type="button" class="export rec-main">● Commencer</button>
        <button type="button" class="ghost rec-keep" hidden>Garder cet enregistrement</button>
        <button type="button" class="link rec-cancel">Annuler</button>
      </div>`;
    document.body.append(dlg);
    const $ = s => dlg.querySelector(s);
    const main = $(".rec-main"), keep = $(".rec-keep"), stateEl = $(".rec-state"), timeEl = $(".rec-time"), audioEl = $(".rec-audio");

    let stream = null, rec = null, chunks = [], blob = null, url = null, timer = null, startedAt = 0, done = false;

    const stopStream = () => { stream?.getTracks().forEach(t => t.stop()); stream = null; };
    const finish = file => {
      if (done) return; done = true;
      clearInterval(timer);
      if (rec && rec.state !== "inactive") { rec.onstop = null; rec.stop(); }
      stopStream();
      audioEl.pause();
      if (url) URL.revokeObjectURL(url);
      dlg.close(); dlg.remove();
      resolve(file);
    };

    async function start() {
      main.disabled = true;
      stateEl.textContent = "Autorisation du micro…";
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      } catch (err) {
        stateEl.textContent = micError(err);
        main.disabled = false; main.textContent = "● Réessayer";
        return;
      }
      if (done) { stopStream(); return; }
      const mime = pickMime();
      rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      chunks = [];
      rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      rec.onstop = () => {
        stopStream();
        clearInterval(timer);
        dlg.classList.remove("live");
        blob = new Blob(chunks, { type: rec.mimeType || mime || "audio/webm" });
        if (blob.size < 500) { stateEl.textContent = "Rien n'a été capté. Vérifiez le micro et recommencez."; blob = null; }
        else {
          if (url) URL.revokeObjectURL(url);
          url = URL.createObjectURL(blob);
          audioEl.src = url; audioEl.hidden = false;
          stateEl.textContent = "Réécoutez avec le lecteur ci-dessous. Si ça vous va, gardez-le ; sinon, recommencez.";
          keep.hidden = false;
        }
        main.disabled = false; main.textContent = "● Recommencer";
      };
      // Morceaux réguliers : rien n'est perdu si l'enregistrement est long.
      rec.start(1000);
      startedAt = performance.now();
      blob = null; keep.hidden = true; audioEl.hidden = true; audioEl.pause();
      dlg.classList.add("live");
      stateEl.textContent = "Enregistrement en cours…";
      timeEl.textContent = "0:00";
      timer = setInterval(() => {
        const s = (performance.now() - startedAt) / 1000;
        timeEl.textContent = fmt(s);
        if (s >= MAX_SECONDS) rec.stop();
      }, 250);
      main.disabled = false; main.textContent = "■ Arrêter";
    }

    main.addEventListener("click", () => {
      if (rec && rec.state === "recording") { main.disabled = true; rec.stop(); return; }
      if (blob && !confirm("Effacer cet enregistrement et recommencer ?")) return;
      start();
    });
    keep.addEventListener("click", () => {
      if (!blob) return;
      const stamp = new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }).replace(":", "h");
      finish(new File([blob], `Ma voix, enregistrée à ${stamp}`, { type: blob.type }));
    });
    $(".rec-cancel").addEventListener("click", () => {
      if (blob && !confirm("Abandonner cet enregistrement ?")) return;
      finish(null);
    });
    dlg.addEventListener("cancel", e => {
      e.preventDefault();
      if (rec?.state === "recording") return; // Échap ne coupe pas un enregistrement en cours
      if (blob && !confirm("Abandonner cet enregistrement ?")) return;
      finish(null);
    });
    dlg.showModal();
    main.focus();
  });
}
