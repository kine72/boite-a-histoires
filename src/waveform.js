// Analyseur de coupe : forme d'onde du son, début et fin à glisser, détection des blancs
// pour répartir un long fichier en plusieurs chapitres (une histoire par morceau).
import { decodeMono } from "./audio.js";

const WIN = 0.02; // une mesure de volume toutes les 20 ms

// Volume (RMS, en dB) de chaque fenêtre de 20 ms.
export function envelope(pcm, sampleRate) {
  const size = Math.max(1, Math.round(sampleRate * WIN));
  const n = Math.ceil(pcm.length / size);
  const db = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    const from = i * size, to = Math.min(pcm.length, from + size);
    for (let j = from; j < to; j++) { const v = pcm[j] / 32768; sum += v * v; }
    db[i] = 10 * Math.log10(sum / Math.max(1, to - from) + 1e-10);
  }
  return db;
}

// Seuil du « blanc » : entre le bruit de fond (10e centile) et le niveau courant (médiane).
const SENSITIVITY = { douce: 0.2, normale: 0.33, forte: 0.5 };
export function silenceThreshold(db, sensitivity = "normale") {
  const sorted = Float32Array.from(db).sort();
  const at = q => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  // Son surtout silencieux (titre court entouré de blancs) : la médiane tombe dans le blanc, on vise plus haut.
  const floor = at(0.1), mid = Math.max(at(0.5), floor + 12);
  return Math.min(floor + Math.max(6, (mid - floor) * (SENSITIVITY[sensitivity] ?? 0.33)), mid - 3);
}

// Blancs d'au moins minSilence secondes entre start et end : [{from, to}] en secondes.
export function findSilences(db, { start = 0, end = Infinity, minSilence = 2, threshold }) {
  const out = [];
  const a = Math.max(0, Math.floor(start / WIN)), b = Math.min(db.length, Math.ceil(end / WIN));
  let run = -1;
  for (let i = a; i <= b; i++) {
    const quiet = i < b && db[i] < threshold;
    if (quiet && run < 0) run = i;
    if (!quiet && run >= 0) {
      if ((i - run) * WIN >= minSilence) out.push({ from: run * WIN, to: i * WIN });
      run = -1;
    }
  }
  return out;
}

// Points de coupe au milieu des blancs, sans ceux qui touchent le début ou la fin.
export function chapterCuts(db, opts) {
  const { start = 0, end = db.length * WIN } = opts;
  return findSilences(db, opts)
    .filter(s => s.from > start + 0.5 && s.to < end - 0.5)
    .map(s => Math.round((s.from + s.to) / 2 * 10) / 10);
}

// Premier et dernier son au-dessus du seuil : retire les blancs du début et de la fin.
export function trimSilence(db, threshold, start = 0, end = db.length * WIN) {
  let a = Math.floor(start / WIN), b = Math.min(db.length, Math.ceil(end / WIN)) - 1;
  while (a < b && db[a] < threshold) a++;
  while (b > a && db[b] < threshold) b--;
  if (a >= b) return { start, end };
  return { start: Math.max(start, a * WIN - 0.2), end: Math.min(end, (b + 1) * WIN + 0.3) };
}

export const formatTime = (t, precise = false) => {
  t = Math.max(0, t);
  const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = t % 60;
  const ss = precise ? s.toFixed(1).replace(".", ",").padStart(4, "0") : String(Math.floor(s)).padStart(2, "0");
  return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + ss;
};
const formatLength = t => t >= 60 ? Math.floor(t / 60) + " min " + String(Math.round(t % 60)).padStart(2, "0") + " s" : t.toFixed(1).replace(".", ",") + " s";

// Ouvre la fenêtre. Renvoie {duration, segments:[{start,end}]} ou null si annulé.
export function openAudioCutter({ file, trimStart = 0, trimEnd = 0, title = "", chapters = true, openSheet, toast }) {
  return new Promise(resolve => {
    const body = `<p class="cut-loading" role="status">Analyse du son…</p>
      <div class="cutter" hidden>
        <div class="cut-zoom"><button type="button" class="iconbtn" data-z="left" aria-label="Voir plus tôt">←</button><button type="button" class="iconbtn" data-z="out" aria-label="Dézoomer">−</button><span class="cut-view-label"></span><button type="button" class="iconbtn" data-z="in" aria-label="Zoomer">+</button><button type="button" class="iconbtn" data-z="right" aria-label="Voir plus tard">→</button></div>
        <canvas class="wave" height="150" aria-label="Forme d'onde : cliquez pour écouter à cet endroit, glissez les poignées vertes pour le début et la fin"></canvas>
        <div class="cut-transport">
          <button type="button" class="export cut-play">▶ Écouter</button>
          <span class="cut-time" aria-live="off"></span>
          <span class="spacer"></span>
          <button type="button" class="ghost" data-at="start">Début ici</button>
          <button type="button" class="ghost" data-at="end">Fin ici</button>
          ${chapters ? `<button type="button" class="ghost" data-at="cut">Couper ici</button>` : ""}
        </div>
        <div class="cut-tools">
          <button type="button" class="ghost cut-trim">Retirer les blancs du début et de la fin</button>
          <span class="cut-detect" ${chapters ? "" : "hidden"}><button type="button" class="ghost cut-find">Trouver les chapitres</button>
            <label>blancs d'au moins <input type="number" class="cut-min" min="0.5" step="0.5" value="2"> s</label>
            <label>sensibilité <select class="cut-sens"><option value="douce">douce</option><option value="normale" selected>normale</option><option value="forte">forte</option></select></label></span>
        </div>
        <p class="sheet-label cut-summary"></p>
        <ol class="cut-segments"></ol>
        <button type="button" class="export sheet-ok"></button>
      </div>`;
    const { dlg, close } = openSheet("Couper l'audio" + (title ? " : " + title : ""), "Cliquez sur la forme d'onde pour écouter à cet endroit. Glissez les poignées vertes pour choisir le début et la fin." + (chapters ? " Chaque trait jaune coupe le son en deux histoires : un long fichier peut ainsi être réparti en chapitres." : ""), body);
    dlg.classList.add("sheet-wide");
    let finished = false;
    const audio = new Audio();
    const src = URL.createObjectURL(file);
    audio.src = src;
    audio.preload = "auto";
    const finish = result => {
      if (finished) return;
      finished = true;
      audio.pause(); audio.removeAttribute("src"); audio.load(); URL.revokeObjectURL(src);
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      resolve(result);
    };
    // La fenêtre peut se fermer par Annuler, Échap ou un clic à côté : on suit sa disparition.
    new MutationObserver((_, obs) => { if (!dlg.isConnected) { obs.disconnect(); finish(null); } }).observe(document.body, { childList: true });

    let raf = 0, db = null, D = 0, threshold = -50;
    let sel = { start: 0, end: 0 }, cuts = [], cursor = 0, view = { from: 0, to: 0 };
    const q = s => dlg.querySelector(s);
    const canvas = q(".wave"), ctx = canvas.getContext("2d");
    const playBtn = q(".cut-play"), timeEl = q(".cut-time"), okBtn = q(".sheet-ok");

    decodeMono(file).then(({ pcm, sampleRate, duration }) => {
      if (finished) return;
      D = duration;
      db = envelope(pcm, sampleRate);
      threshold = silenceThreshold(db);
      sel = { start: Math.min(D, trimStart), end: Math.max(Math.min(D, trimStart), D - trimEnd) };
      if (sel.end - sel.start < 0.2) sel = { start: 0, end: D };
      view = { from: 0, to: D };
      cursor = sel.start;
      q(".cut-loading").remove();
      q(".cutter").hidden = false;
      draw(); update();
    }).catch(err => {
      console.error("Analyse audio :", err);
      const l = q(".cut-loading");
      if (l) l.textContent = "Ce son ne peut pas être analysé : " + (err?.message || "format illisible") + ".";
    });

    // --- Dessin ---
    const X = t => (t - view.from) / (view.to - view.from) * canvas.width;
    const T = x => view.from + x / canvas.width * (view.to - view.from);
    function draw() {
      if (!db) return;
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(200, Math.round(canvas.clientWidth * dpr));
      if (canvas.width !== w) { canvas.width = w; canvas.height = Math.round(150 * dpr); }
      const H = canvas.height, mid = H / 2;
      ctx.fillStyle = "#1D2B3A"; ctx.fillRect(0, 0, w, H);
      // Hors sélection : grisé.
      ctx.fillStyle = "#2a3644";
      ctx.fillRect(0, 0, Math.max(0, X(sel.start)), H);
      ctx.fillRect(X(sel.end), 0, w - X(sel.end), H);
      const perPx = (view.to - view.from) / w / WIN;
      for (let x = 0; x < w; x++) {
        const a = Math.floor((view.from / WIN) + x * perPx), b = Math.max(a + 1, Math.floor((view.from / WIN) + (x + 1) * perPx));
        let m = -100;
        for (let i = a; i < b && i < db.length; i++) if (db[i] > m) m = db[i];
        const t = T(x);
        const inside = t >= sel.start && t <= sel.end;
        const amp = Math.max(0, (m + 60) / 60);
        ctx.fillStyle = !inside ? "#55606c" : m < threshold ? "#6f8f80" : "#B7D3C4";
        const h = Math.max(1, amp * (H / 2 - 6));
        ctx.fillRect(x, mid - h, 1, h * 2);
      }
      // Coupes de chapitres.
      ctx.font = `${Math.round(12 * dpr)}px system-ui,sans-serif`;
      cuts.forEach((c, i) => {
        const x = X(c);
        ctx.fillStyle = "#F3B43C"; ctx.fillRect(x - dpr, 0, 2 * dpr, H);
        ctx.fillText(String(i + 2), x + 4 * dpr, 14 * dpr);
      });
      ctx.fillStyle = "#F3B43C"; if (cuts.length) ctx.fillText("1", X(sel.start) + 8 * dpr, 14 * dpr);
      // Poignées début et fin.
      for (const t of [sel.start, sel.end]) {
        const x = X(t);
        ctx.fillStyle = "#4FBF8A"; ctx.fillRect(x - 1.5 * dpr, 0, 3 * dpr, H);
        ctx.fillRect(x - 7 * dpr, H - 22 * dpr, 14 * dpr, 22 * dpr);
      }
      // Tête de lecture.
      ctx.fillStyle = "#FF6B5B"; ctx.fillRect(X(cursor) - dpr, 0, 2 * dpr, H);
      q(".cut-view-label").textContent = view.to - view.from < D - 0.01 ? formatTime(view.from) + " → " + formatTime(view.to) : "Tout le son (" + formatTime(D) + ")";
    }
    const segments = () => {
      const pts = [sel.start, ...cuts.filter(c => c > sel.start + 0.2 && c < sel.end - 0.2).sort((a, b) => a - b), sel.end];
      return pts.slice(1).map((end, i) => ({ start: pts[i], end }));
    };
    function update() {
      const segs = segments();
      timeEl.textContent = formatTime(cursor, true) + " / " + formatTime(D);
      q(".cut-summary").textContent = segs.length > 1
        ? `${segs.length} morceaux : chacun deviendra une histoire.`
        : `Extrait gardé : ${formatTime(sel.start, true)} → ${formatTime(sel.end, true)} (${formatLength(sel.end - sel.start)} sur ${formatLength(D)}).`;
      q(".cut-segments").innerHTML = segs.length > 1 ? segs.map((s, i) => `<li><button type="button" class="link" data-seg="${i}">${i + 1}. ${formatTime(s.start)} → ${formatTime(s.end)}</button> <small>${formatLength(s.end - s.start)}</small>${i ? ` <button type="button" class="iconbtn danger" data-uncut="${i - 1}" aria-label="Retirer cette coupe" title="Recoller au morceau précédent">×</button>` : ""}</li>`).join("") : "";
      okBtn.textContent = segs.length > 1 ? `Créer ${segs.length} histoires` : "Garder cet extrait";
      okBtn.disabled = segs.some(s => s.end - s.start < 0.2);
    }
    const refresh = () => { draw(); update(); };

    // --- Lecture ---
    let stopAt = Infinity;
    function tick() {
      cursor = audio.currentTime;
      if (cursor >= stopAt) { audio.pause(); cursor = stopAt; }
      draw(); timeEl.textContent = formatTime(cursor, true) + " / " + formatTime(D);
      if (!audio.paused) raf = requestAnimationFrame(tick);
    }
    audio.addEventListener("play", () => { playBtn.textContent = "⏸ Pause"; raf = requestAnimationFrame(tick); });
    audio.addEventListener("pause", () => { playBtn.textContent = "▶ Écouter"; cancelAnimationFrame(raf); refresh(); });
    function playFrom(t, until = Infinity) {
      cursor = t; stopAt = until;
      audio.currentTime = t;
      audio.play().catch(() => toast("Lecture bloquée par le navigateur."));
    }
    playBtn.addEventListener("click", () => {
      if (!audio.paused) { audio.pause(); return; }
      const from = cursor >= sel.end - 0.05 || cursor < sel.start ? sel.start : cursor;
      playFrom(from, sel.end);
    });

    // --- Souris et doigt sur la forme d'onde ---
    let drag = null;
    const pos = e => { const r = canvas.getBoundingClientRect(); return (e.clientX - r.left) / r.width * canvas.width; };
    canvas.addEventListener("pointerdown", e => {
      if (!db) return;
      const x = pos(e), near = 10 * (window.devicePixelRatio || 1) * (e.pointerType === "touch" ? 2 : 1);
      const hits = [["start", -1, X(sel.start)], ["end", -1, X(sel.end)], ...cuts.map((c, i) => ["cut", i, X(c)])]
        .map(h => [...h, Math.abs(h[2] - x)]).filter(h => h[3] <= near).sort((a, b) => a[3] - b[3]);
      if (hits.length) { drag = { kind: hits[0][0], i: hits[0][1] }; canvas.setPointerCapture(e.pointerId); e.preventDefault(); return; }
      const t = Math.max(0, Math.min(D, T(x)));
      if (!audio.paused) playFrom(t, t < sel.end ? sel.end : Infinity);
      else { cursor = t; audio.currentTime = t; refresh(); }
    });
    canvas.addEventListener("pointermove", e => {
      const x = pos(e);
      if (!drag) {
        const near = 10 * (window.devicePixelRatio || 1);
        canvas.style.cursor = [sel.start, sel.end, ...cuts].some(t => Math.abs(X(t) - x) <= near) ? "ew-resize" : "pointer";
        return;
      }
      const t = Math.round(Math.max(0, Math.min(D, T(x))) * 10) / 10;
      if (drag.kind === "start") sel.start = Math.min(t, sel.end - 0.2);
      else if (drag.kind === "end") sel.end = Math.max(t, sel.start + 0.2);
      else cuts[drag.i] = Math.max(sel.start + 0.2, Math.min(sel.end - 0.2, t));
      refresh();
    });
    const endDrag = () => {
      if (!drag) return;
      if (drag.kind === "start") cursor = sel.start;
      drag = null;
      cuts = cuts.filter(c => c > sel.start + 0.2 && c < sel.end - 0.2).sort((a, b) => a - b);
      refresh();
    };
    canvas.addEventListener("pointerup", endDrag);
    canvas.addEventListener("pointercancel", endDrag);
    canvas.addEventListener("wheel", e => { if (!db) return; e.preventDefault(); zoom(e.deltaY < 0 ? 0.6 : 1 / 0.6, T(pos(e))); }, { passive: false });

    function zoom(factor, center = cursor) {
      const span = Math.max(2, Math.min(D, (view.to - view.from) * factor));
      let from = center - (center - view.from) / (view.to - view.from) * span;
      from = Math.max(0, Math.min(D - span, from));
      view = { from, to: from + span };
      draw();
    }
    function pan(dir) {
      const span = view.to - view.from, from = Math.max(0, Math.min(D - span, view.from + dir * span * 0.5));
      view = { from, to: from + span };
      draw();
    }
    q(".cut-zoom").addEventListener("click", e => {
      const z = e.target.closest("[data-z]")?.dataset.z; if (!z || !db) return;
      if (z === "in") zoom(0.5); if (z === "out") zoom(2); if (z === "left") pan(-1); if (z === "right") pan(1);
    });

    // --- Boutons ---
    q(".cut-transport").addEventListener("click", e => {
      const at = e.target.closest("[data-at]")?.dataset.at; if (!at || !db) return;
      const t = Math.round(cursor * 10) / 10;
      if (at === "start") { if (t >= sel.end - 0.2) { toast("Le début doit être avant la fin."); return; } sel.start = t; }
      if (at === "end") { if (t <= sel.start + 0.2) { toast("La fin doit être après le début."); return; } sel.end = t; }
      if (at === "cut") {
        if (t <= sel.start + 0.2 || t >= sel.end - 0.2) { toast("Placez la tête de lecture (trait rouge) dans la partie gardée."); return; }
        if (cuts.some(c => Math.abs(c - t) < 0.2)) return;
        cuts.push(t); cuts.sort((a, b) => a - b);
      }
      cuts = cuts.filter(c => c > sel.start + 0.2 && c < sel.end - 0.2);
      refresh();
    });
    q(".cut-trim").addEventListener("click", () => {
      if (!db) return;
      threshold = silenceThreshold(db, q(".cut-sens").value);
      sel = trimSilence(db, threshold, sel.start, sel.end);
      sel.start = Math.round(sel.start * 10) / 10; sel.end = Math.round(sel.end * 10) / 10;
      cuts = cuts.filter(c => c > sel.start + 0.2 && c < sel.end - 0.2);
      cursor = sel.start; refresh();
      toast(`Extrait gardé : ${formatTime(sel.start, true)} → ${formatTime(sel.end, true)}.`);
    });
    q(".cut-find").addEventListener("click", () => {
      if (!db) return;
      const minSilence = Math.max(0.3, Number(q(".cut-min").value) || 2);
      threshold = silenceThreshold(db, q(".cut-sens").value);
      cuts = chapterCuts(db, { start: sel.start, end: sel.end, minSilence, threshold });
      refresh();
      toast(cuts.length ? `${cuts.length + 1} chapitres trouvés. Écoutez chaque coupe, déplacez ou retirez celles qui tombent mal.` : `Aucun blanc d'au moins ${String(minSilence).replace(".", ",")} s. Essayez une durée plus courte ou une sensibilité plus forte.`);
    });
    q(".cut-segments").addEventListener("click", e => {
      const un = e.target.closest("[data-uncut]");
      if (un) { const kept = segments().slice(1).map(s => s.start); kept.splice(Number(un.dataset.uncut), 1); cuts = kept; refresh(); return; }
      const seg = e.target.closest("[data-seg]");
      if (seg) {
        const s = segments()[Number(seg.dataset.seg)];
        if (view.to - view.from < D && (s.start < view.from || s.start > view.to)) { const span = view.to - view.from; const from = Math.max(0, Math.min(D - span, s.start - span * 0.1)); view = { from, to: from + span }; }
        playFrom(s.start, s.end);
      }
    });
    dlg.addEventListener("keydown", e => {
      if (e.key === " " && !e.target.closest("input,select,button")) { e.preventDefault(); playBtn.click(); }
    });
    okBtn.addEventListener("click", () => {
      const result = { duration: D, segments: segments() };
      finish(result);
      close();
    });
    function onResize() { draw(); }
    window.addEventListener("resize", onResize);
  });
}
