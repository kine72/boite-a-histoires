// Enregistrement au micro avec montage : on voit le son arriver, on met en pause, on retire un passage raté
// (la dernière phrase d'un clic, ou une sélection à la souris), puis on reprend l'enregistrement à la suite.
// Le son est capté brut (mono 16 bits) puis encodé en MP3 quand on le garde.
import { encodePcmToMp3 } from "./audio.js";
import { envelope, silenceThreshold, formatTime } from "./waveform.js";

const MAX_SECONDS = 60 * 60; // garde-fou : une heure au plus
const WIN = 0.02; // même pas que l'analyseur de coupe : une mesure toutes les 20 ms

// Le module de capture : il renvoie des paquets d'environ 4 096 échantillons du premier canal.
const WORKLET = `class Tap extends AudioWorkletProcessor{constructor(){super();this.buf=new Float32Array(4096);this.n=0}
process(inputs){const ch=inputs[0]&&inputs[0][0];if(ch){for(let i=0;i<ch.length;i++){this.buf[this.n++]=ch[i];if(this.n===this.buf.length){this.port.postMessage(this.buf);this.buf=new Float32Array(4096);this.n=0}}}return true}}
registerProcessor("tap",Tap);`;

export const canRecord = () => Boolean(navigator.mediaDevices?.getUserMedia) && typeof AudioWorkletNode !== "undefined" && window.isSecureContext;

function micError(err) {
  if (err?.name === "NotAllowedError" || err?.name === "SecurityError") return "Le micro est refusé. Autorisez-le dans la barre d'adresse du navigateur (icône de cadenas ou de micro), puis réessayez.";
  if (err?.name === "NotFoundError" || err?.name === "OverconstrainedError") return "Aucun micro n'a été trouvé sur cet appareil.";
  if (err?.name === "NotReadableError") return "Le micro est déjà utilisé par une autre application. Fermez-la, puis réessayez.";
  return "Le micro n'a pas pu démarrer (" + (err?.message || "erreur inconnue") + ").";
}

// Tampon qui grandit, où l'on peut retirer un morceau n'importe où.
class Tape {
  constructor() { this.data = new Int16Array(44100 * 30); this.length = 0; this.rate = 44100; }
  append(f32) {
    if (this.length + f32.length > this.data.length) {
      const bigger = new Int16Array(Math.max(this.data.length * 2, this.length + f32.length));
      bigger.set(this.data.subarray(0, this.length)); this.data = bigger;
    }
    for (let i = 0; i < f32.length; i++) { const v = Math.round(f32[i] * 32767); this.data[this.length + i] = v > 32767 ? 32767 : v < -32768 ? -32768 : v; }
    this.length += f32.length;
  }
  remove(from, to) {
    from = Math.max(0, Math.min(this.length, from)); to = Math.max(from, Math.min(this.length, to));
    const removed = this.data.slice(from, to);
    this.data.copyWithin(from, to, this.length);
    this.length -= to - from;
    return removed;
  }
  insert(at, pcm) {
    if (this.length + pcm.length > this.data.length) {
      const bigger = new Int16Array(this.length + pcm.length + 44100 * 30);
      bigger.set(this.data.subarray(0, this.length)); this.data = bigger;
    }
    this.data.copyWithin(at + pcm.length, at, this.length);
    this.data.set(pcm, at);
    this.length += pcm.length;
  }
  get pcm() { return this.data.subarray(0, this.length); }
  get duration() { return this.length / this.rate; }
}

// Début de la dernière phrase : on remonte depuis la fin, on passe le blanc final,
// puis la parole, jusqu'au blanc précédent (au moins 0,35 s). Renvoie un temps en secondes.
function lastPhraseStart(db, threshold) {
  let i = db.length - 1;
  while (i >= 0 && db[i] < threshold) i--;          // blanc de fin
  if (i < 0) return 0;
  const need = Math.round(0.35 / WIN);
  let quiet = 0;
  for (; i >= 0; i--) {
    if (db[i] < threshold) { if (++quiet >= need) break; } else quiet = 0;
  }
  if (i < 0) return 0;
  // On garde un petit bout du blanc avant la phrase retirée.
  return Math.min(db.length, i + quiet - Math.round(0.15 / WIN)) * WIN;
}

// Ouvre la fenêtre d'enregistrement. Renvoie un File (MP3), ou null si la personne annule.
export function recordVoice({ what, hint = "" }) {
  return new Promise(resolve => {
    const dlg = document.createElement("dialog");
    dlg.className = "recorder";
    dlg.innerHTML = `
      <h2>Enregistrer ${what}</h2>
      <p class="hint">${hint || "Parlez près du micro, dans une pièce calme."} Un raté ? « Retirer la dernière phrase » efface depuis votre dernière pause : relisez simplement la phrase.</p>
      <div class="rec-zone">
        <span class="rec-dot" aria-hidden="true"></span>
        <span class="rec-time" aria-live="off">0:00</span>
        <span class="rec-state" role="status">Prêt.</span>
      </div>
      <canvas class="rec-wave" height="120" aria-label="Le son enregistré. En pause : cliquez pour placer la lecture, glissez pour sélectionner un passage."></canvas>
      <div class="rec-view" hidden><button type="button" class="iconbtn" data-z="left" aria-label="Voir plus tôt">←</button><button type="button" class="iconbtn" data-z="out" aria-label="Dézoomer">−</button><span class="rec-view-label"></span><button type="button" class="iconbtn" data-z="in" aria-label="Zoomer">+</button><button type="button" class="iconbtn" data-z="right" aria-label="Voir plus tard">→</button><button type="button" class="ghost" data-z="all">Tout voir</button></div>
      <div class="rec-edit">
        <button type="button" class="ghost rec-undo-phrase" disabled>⟲ Retirer la dernière phrase</button>
        <button type="button" class="ghost rec-listen" hidden>▶ Écouter</button>
        <button type="button" class="ghost rec-delete" hidden disabled>✂ Supprimer la sélection</button>
        <button type="button" class="ghost rec-restore" hidden>↶ Annuler la suppression</button>
      </div>
      <div class="rec-buttons">
        <button type="button" class="export rec-main">● Commencer</button>
        <button type="button" class="ghost rec-keep" hidden>Garder cet enregistrement</button>
        <button type="button" class="link rec-reset" hidden>Tout effacer et recommencer</button>
        <button type="button" class="link rec-cancel">Annuler</button>
      </div>`;
    document.body.append(dlg);
    const $ = s => dlg.querySelector(s);
    const main = $(".rec-main"), keep = $(".rec-keep"), stateEl = $(".rec-state"), timeEl = $(".rec-time");
    const canvas = $(".rec-wave"), ctx = canvas.getContext("2d");
    const undoPhrase = $(".rec-undo-phrase"), listen = $(".rec-listen"), del = $(".rec-delete"), restore = $(".rec-restore"), reset = $(".rec-reset"), viewBar = $(".rec-view");

    const tape = new Tape();
    let ac = null, stream = null, source = null, tap = null, recording = false, done = false, busy = false;
    let db = new Float32Array(0), threshold = -50;
    let sel = null, cursor = 0, view = null, undo = [];
    let player = null, playStart = 0, playFrom = 0, raf = 0;

    // --- Enveloppe tenue à jour pendant l'enregistrement ---
    const win = () => Math.round(tape.rate * WIN);
    function rebuildEnvelope() { db = envelope(tape.pcm, tape.rate); }
    function extendEnvelope() {
      const size = win(), have = db.length, full = Math.floor(tape.length / size);
      if (full <= have) return;
      const next = new Float32Array(full); next.set(db);
      const d = tape.data;
      for (let w = have; w < full; w++) {
        let sum = 0;
        for (let j = w * size, end = j + size; j < end; j++) { const v = d[j] / 32768; sum += v * v; }
        next[w] = 10 * Math.log10(sum / size + 1e-10);
      }
      db = next;
    }

    // --- Dessin ---
    const span = () => view ? view.to - view.from : 0;
    const X = t => (t - view.from) / span() * canvas.width;
    const T = x => view.from + x / canvas.width * span();
    function draw() {
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(200, Math.round(canvas.clientWidth * dpr));
      if (canvas.width !== w) { canvas.width = w; canvas.height = Math.round(120 * dpr); }
      const H = canvas.height, mid = H / 2, D = tape.duration;
      // Pendant l'enregistrement : les 20 dernières secondes défilent. En pause : la vue choisie.
      if (recording || !view) { const len = Math.max(20, recording ? 20 : D); view = { from: Math.max(0, D - len), to: Math.max(D, len) }; }
      ctx.fillStyle = "#1D2B3A"; ctx.fillRect(0, 0, w, H);
      if (sel) { ctx.fillStyle = "#5b3a2a"; ctx.fillRect(X(sel.from), 0, X(sel.to) - X(sel.from), H); }
      const perPx = span() / w / WIN;
      for (let x = 0; x < w; x++) {
        const a = Math.floor(view.from / WIN + x * perPx), b = Math.max(a + 1, Math.floor(view.from / WIN + (x + 1) * perPx));
        if (a >= db.length) break;
        let m = -100;
        for (let i = a; i < b && i < db.length; i++) if (db[i] > m) m = db[i];
        const t = T(x), inSel = sel && t >= sel.from && t <= sel.to;
        ctx.fillStyle = inSel ? "#FF8A7A" : m < threshold ? "#6f8f80" : "#B7D3C4";
        const h = Math.max(1, Math.max(0, (m + 60) / 60) * (H / 2 - 4));
        ctx.fillRect(x, mid - h, 1, h * 2);
      }
      if (!recording) { ctx.fillStyle = "#F3B43C"; ctx.fillRect(X(cursor) - dpr, 0, 2 * dpr, H); }
      $(".rec-view-label").textContent = span() < D - 0.05 ? formatTime(view.from) + " → " + formatTime(Math.min(D, view.to)) : "Tout (" + formatTime(D) + ")";
    }
    function updateUi() {
      const has = tape.length > tape.rate * 0.2;
      timeEl.textContent = formatTime(tape.duration);
      undoPhrase.disabled = !has || busy;
      const paused = !recording && has;
      for (const el of [listen, viewBar]) el.hidden = !paused;
      del.hidden = !paused; del.disabled = !sel || sel.to - sel.from < 0.05;
      restore.hidden = !undo.length || recording;
      keep.hidden = !paused; reset.hidden = !paused;
      keep.disabled = busy;
      if (!busy) main.textContent = recording ? "⏸ Pause" : has ? "● Reprendre l'enregistrement" : "● Commencer";
      draw();
    }

    // --- Micro ---
    async function openMic() {
      stateEl.textContent = "Autorisation du micro…";
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      if (done) { stream.getTracks().forEach(t => t.stop()); return false; }
      ac = new AudioContext();
      tape.rate = ac.sampleRate;
      const url = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" }));
      try { await ac.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
      source = ac.createMediaStreamSource(stream);
      tap = new AudioWorkletNode(ac, "tap");
      tap.port.onmessage = e => {
        if (!recording) return;
        tape.append(e.data);
        extendEnvelope();
        if (tape.duration >= MAX_SECONDS) pause("Une heure atteinte : l'enregistrement est mis en pause.");
      };
      // Le module doit être relié à la sortie pour tourner ; il n'émet aucun son.
      const mute = ac.createGain(); mute.gain.value = 0;
      source.connect(tap).connect(mute).connect(ac.destination);
      return true;
    }
    async function record() {
      stopListening();
      busy = true; main.disabled = true;
      try {
        if (!ac && !(await openMic())) return;
        await ac.resume();
      } catch (err) {
        stateEl.textContent = micError(err);
        busy = false; main.disabled = false; main.textContent = "● Réessayer";
        return;
      } finally { busy = false; main.disabled = false; }
      sel = null; recording = true;
      dlg.classList.add("live");
      stateEl.textContent = tape.length ? "Enregistrement repris, à la suite." : "Enregistrement en cours…";
      updateUi();
      const loop = () => { if (!recording) return; timeEl.textContent = formatTime(tape.duration); undoPhrase.disabled = tape.length < tape.rate * 0.2; draw(); raf = requestAnimationFrame(loop); };
      raf = requestAnimationFrame(loop);
    }
    function pause(msg) {
      recording = false;
      cancelAnimationFrame(raf);
      dlg.classList.remove("live");
      threshold = silenceThreshold(db.length ? db : new Float32Array([-60]));
      cursor = tape.duration;
      const D = tape.duration, len = Math.min(D, 30);
      view = { from: Math.max(0, D - len), to: Math.max(D, 0.5) };
      if (tape.length < tape.rate * 0.2) stateEl.textContent = "Rien n'a été capté. Vérifiez le micro et recommencez.";
      else stateEl.textContent = msg || "En pause. Écoutez, retirez les ratés, puis reprenez ou gardez l'enregistrement.";
      updateUi();
    }
    const closeMic = () => { stream?.getTracks().forEach(t => t.stop()); ac?.close().catch(() => {}); stream = ac = null; };

    // --- Écoute (en pause) ---
    function stopListening() {
      if (player) { player.onended = null; try { player.stop(); } catch {} player = null; }
      cancelAnimationFrame(raf);
      listen.textContent = "▶ Écouter";
    }
    function startListening(from, to = tape.duration) {
      stopListening();
      if (!ac) return;
      ac.resume();
      to = Math.min(tape.duration, to, from + 300); // au plus 5 minutes d'un coup
      const a = Math.floor(from * tape.rate), b = Math.floor(to * tape.rate);
      if (b - a < 10) return;
      const buf = ac.createBuffer(1, b - a, tape.rate), ch = buf.getChannelData(0), d = tape.data;
      for (let i = a; i < b; i++) ch[i - a] = d[i] / 32768;
      player = ac.createBufferSource(); player.buffer = buf; player.connect(ac.destination);
      playStart = ac.currentTime; playFrom = from;
      player.onended = () => { player = null; listen.textContent = "▶ Écouter"; cancelAnimationFrame(raf); draw(); };
      player.start();
      listen.textContent = "⏸ Arrêter l'écoute";
      const loop = () => { if (!player) return; cursor = Math.min(to, playFrom + ac.currentTime - playStart); draw(); raf = requestAnimationFrame(loop); };
      raf = requestAnimationFrame(loop);
    }
    listen.addEventListener("click", () => {
      if (player) { stopListening(); return; }
      if (sel) startListening(sel.from, sel.to);
      else startListening(cursor >= tape.duration - 0.1 ? Math.max(0, tape.duration - 10) : cursor);
    });

    // --- Retirer ---
    function cut(from, to, label) {
      const removed = tape.remove(Math.floor(from * tape.rate), Math.floor(to * tape.rate));
      if (!removed.length) return;
      undo.push({ at: Math.floor(from * tape.rate), pcm: removed });
      if (undo.length > 20) undo.shift();
      rebuildEnvelope();
      sel = null; cursor = Math.min(from, tape.duration);
      if (view && view.to > tape.duration + 0.5) { const s = span(); view = { from: Math.max(0, tape.duration - s), to: Math.max(tape.duration, s) }; }
      stateEl.textContent = `${label} : ${formatLength(removed.length / tape.rate)} retirée(s).` + (recording ? " Relisez la phrase, l'enregistrement continue." : "");
      updateUi();
    }
    const formatLength = s => s >= 60 ? formatTime(s) : s.toFixed(1).replace(".", ",") + " s";
    undoPhrase.addEventListener("click", () => {
      if (!tape.length) return;
      const thr = silenceThreshold(db.length > 50 ? db.subarray(Math.max(0, db.length - 1500)) : db);
      let from = lastPhraseStart(db, thr);
      if (tape.duration - from < 0.3) from = Math.max(0, tape.duration - 3); // pas de phrase nette : on recule de 3 s
      cut(from, tape.duration, "Dernière phrase");
    });
    del.addEventListener("click", () => { if (sel) { stopListening(); cut(sel.from, sel.to, "Sélection"); } });
    restore.addEventListener("click", () => {
      const last = undo.pop(); if (!last) return;
      stopListening();
      tape.insert(Math.min(last.at, tape.length), last.pcm);
      rebuildEnvelope();
      stateEl.textContent = "Passage remis en place.";
      updateUi();
    });
    reset.addEventListener("click", () => {
      if (!confirm("Effacer tout l'enregistrement et recommencer ?")) return;
      stopListening();
      tape.length = 0; db = new Float32Array(0); undo = []; sel = null; cursor = 0; view = null;
      stateEl.textContent = "Prêt.";
      updateUi();
    });

    // --- Sélection à la souris ou au doigt (en pause) ---
    let down = null;
    const pos = e => { const r = canvas.getBoundingClientRect(); return (e.clientX - r.left) / r.width * canvas.width; };
    const clampT = t => Math.max(0, Math.min(tape.duration, t));
    canvas.addEventListener("pointerdown", e => {
      if (recording || !tape.length) return;
      down = { x: pos(e), t: clampT(T(pos(e))) };
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", e => {
      if (!down) return;
      const x = pos(e);
      if (Math.abs(x - down.x) < 4 * (window.devicePixelRatio || 1) && !sel) return;
      const t = clampT(T(x));
      sel = { from: Math.min(down.t, t), to: Math.max(down.t, t) };
      updateUi();
    });
    const up = e => {
      if (!down) return;
      const moved = Math.abs(pos(e) - down.x) >= 4 * (window.devicePixelRatio || 1);
      if (!moved) { sel = null; cursor = down.t; if (player) startListening(cursor); }
      else if (sel) cursor = sel.from;
      down = null;
      updateUi();
    };
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", () => { down = null; });
    canvas.addEventListener("wheel", e => { if (recording || !view) return; e.preventDefault(); zoom(e.deltaY < 0 ? 0.6 : 1 / 0.6, T(pos(e))); }, { passive: false });
    function zoom(f, center = cursor) {
      const D = tape.duration, s = Math.max(2, Math.min(Math.max(D, 2), span() * f));
      let from = center - (center - view.from) / span() * s; from = Math.max(0, Math.min(Math.max(0, D - s), from));
      view = { from, to: from + s }; draw();
    }
    viewBar.addEventListener("click", e => {
      const z = e.target.closest("[data-z]")?.dataset.z; if (!z || !view) return;
      const D = tape.duration, s = span();
      if (z === "in") zoom(0.5); if (z === "out") zoom(2);
      if (z === "all") { view = { from: 0, to: Math.max(D, 2) }; draw(); }
      if (z === "left" || z === "right") { const from = Math.max(0, Math.min(Math.max(0, D - s), view.from + (z === "left" ? -0.5 : 0.5) * s)); view = { from, to: from + s }; draw(); }
      updateUi();
    });

    // --- Boutons principaux ---
    main.addEventListener("click", () => { if (recording) pause(); else record(); });
    const finish = file => {
      if (done) return; done = true;
      recording = false; stopListening(); closeMic();
      window.removeEventListener("resize", draw);
      dlg.close(); dlg.remove();
      resolve(file);
    };
    keep.addEventListener("click", async () => {
      if (recording || tape.length < tape.rate * 0.2 || busy) return;
      stopListening();
      busy = true; main.disabled = true; keep.disabled = true;
      stateEl.textContent = "Conversion en MP3…";
      try {
        const mp3 = await encodePcmToMp3(tape.pcm, tape.rate, p => { stateEl.textContent = "Conversion en MP3 : " + Math.round(p * 100) + " %"; });
        const stamp = new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }).replace(":", "h");
        finish(new File([mp3], `Ma voix, enregistrée à ${stamp}.mp3`, { type: "audio/mpeg" }));
      } catch (err) {
        console.error("Enregistrement :", err);
        stateEl.textContent = "Conversion impossible : " + (err?.message || "erreur inconnue") + ".";
        busy = false; main.disabled = false; updateUi();
      }
    });
    const abandon = () => {
      if (tape.length > tape.rate && !confirm("Abandonner cet enregistrement ?")) return;
      finish(null);
    };
    $(".rec-cancel").addEventListener("click", abandon);
    dlg.addEventListener("cancel", e => {
      e.preventDefault();
      if (recording || busy) return; // Échap ne coupe pas un enregistrement en cours
      abandon();
    });
    window.addEventListener("resize", draw);
    dlg.showModal();
    updateUi();
    main.focus();
  });
}
