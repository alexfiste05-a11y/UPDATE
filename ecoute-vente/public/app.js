// Écoute Vente — logique de la page
(() => {
  const $ = (id) => document.getElementById(id);
  const els = {
    legal: $("legal"), legalOk: $("legal-ok"), mode: $("mode"),
    start: $("btn-start"), stop: $("btn-stop"), timer: $("timer"), status: $("status"),
    voicesBar: $("voices-bar"), voices: $("voices"),
    transcript: $("transcript"), interim: $("interim"),
    example: $("btn-example"), reset: $("btn-reset"),
    panel: $("analysis-panel"), reformulation: $("reformulation"), analysis: $("analysis"),
    reanalyze: $("btn-reanalyze"), copy: $("btn-copy"), save: $("btn-save"), saveInfo: $("save-info"),
    menu: $("name-menu"),
  };

  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const KNOWN_COLORS = { "Esteban": "#1f6fd1", "Binôme": "#7a3fc4", "Pharmacien": "#2f7d5b" };
  const PALETTE = ["#d9822b", "#c2417a", "#0f8b8d", "#8d6e3f", "#5b6b8c"];

  const state = {
    config: { deepgram: false, claude: false },
    mode: "browser",          // "deepgram" ou "browser"
    listening: false,
    lines: [],                // { speaker: number|null, name: string|null, text }
    names: {},                // numéro de voix -> nom
    analysis: "",
    filename: null,
    startedAt: 0,
    timerId: null,
    ws: null, recorder: null, stream: null, recog: null,
    wakeLock: null,
  };

  // ---------- Démarrage ----------
  els.legalOk.onclick = () => els.legal.classList.add("hidden");

  fetch("/api/config").then((r) => r.json()).then((cfg) => {
    state.config = cfg;
    if (cfg.deepgram) {
      state.mode = "deepgram";
      els.mode.textContent = "Mode Deepgram : voix séparées";
    } else if (SpeechRec) {
      els.mode.textContent = "Mode secours : micro du navigateur (voix non séparées)";
      els.mode.classList.add("warn");
    } else {
      els.mode.textContent = "Pas de clé Deepgram et navigateur sans reconnaissance vocale : utilise Chrome";
      els.mode.classList.add("warn");
    }
    if (!cfg.claude) setStatus("⚠️ Clé Claude absente : la transcription marche, pas l'analyse.");
  }).catch(() => setStatus("Serveur injoignable : relance « npm start »."));

  // ---------- Affichage ----------
  function setStatus(text, rec = false) {
    els.status.textContent = text;
    els.status.classList.toggle("rec", rec);
  }

  function labelOf(line) {
    if (line.name) return line.name;
    if (line.speaker === null) return "Voix ?";
    return state.names[line.speaker] || `Voix ${line.speaker + 1}`;
  }
  function colorOf(label, speaker) {
    if (KNOWN_COLORS[label]) return KNOWN_COLORS[label];
    if (speaker === null || speaker === undefined) return "#8a8a90";
    return PALETTE[speaker % PALETTE.length];
  }

  function escapeHtml(s) {
    return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  }

  function renderTranscript() {
    if (!state.lines.length) return;
    const atBottom = els.transcript.scrollHeight - els.transcript.scrollTop - els.transcript.clientHeight < 60;
    els.transcript.innerHTML = "";
    state.lines.forEach((line, i) => {
      const label = labelOf(line);
      const div = document.createElement("div");
      div.className = "line";
      const who = document.createElement("button");
      who.className = "who";
      who.textContent = label;
      who.style.background = colorOf(label, line.speaker);
      who.title = "Cliquer pour changer le nom";
      who.onclick = (e) => openMenu(e.currentTarget, line.speaker !== null && !line.name ? { speaker: line.speaker } : { line: i });
      const said = document.createElement("span");
      said.className = "said";
      said.textContent = line.text;
      div.append(who, said);
      els.transcript.append(div);
    });
    if (atBottom) els.transcript.scrollTop = els.transcript.scrollHeight;
    renderVoices();
  }

  function renderVoices() {
    const speakers = [...new Set(state.lines.map((l) => l.speaker).filter((s) => s !== null))].sort();
    els.voicesBar.classList.toggle("hidden", speakers.length === 0);
    els.voices.innerHTML = "";
    speakers.forEach((sp) => {
      const label = state.names[sp] || `Voix ${sp + 1}`;
      const b = document.createElement("button");
      b.className = "chip";
      b.textContent = label;
      b.style.background = colorOf(label, sp);
      b.onclick = (e) => openMenu(e.currentTarget, { speaker: sp });
      els.voices.append(b);
    });
  }

  // ---------- Nommer les voix ----------
  let menuTarget = null;
  function openMenu(anchor, target) {
    menuTarget = target;
    const r = anchor.getBoundingClientRect();
    els.menu.style.left = `${r.left + window.scrollX}px`;
    els.menu.style.top = `${r.bottom + window.scrollY + 4}px`;
    els.menu.classList.remove("hidden");
  }
  els.menu.addEventListener("click", (e) => {
    const btn = e.target.closest("button");
    if (!btn || !menuTarget) return;
    let name = btn.dataset.name;
    if (name === "__autre") name = (prompt("Nom de cette voix :") || "").trim();
    if (name) {
      if (menuTarget.speaker !== undefined) state.names[menuTarget.speaker] = name;
      else state.lines[menuTarget.line].name = name;
      renderTranscript();
    }
    els.menu.classList.add("hidden");
    menuTarget = null;
  });
  document.addEventListener("click", (e) => {
    if (!els.menu.contains(e.target) && !e.target.closest(".who, .chip")) els.menu.classList.add("hidden");
  });

  // ---------- Ajout de texte ----------
  function addFinal(speaker, text) {
    text = text.trim();
    if (!text) return;
    if (!state.lines.length) els.transcript.innerHTML = "";
    const last = state.lines[state.lines.length - 1];
    if (last && speaker !== null && last.speaker === speaker && !last.name) last.text += " " + text;
    else state.lines.push({ speaker, name: null, text });
    renderTranscript();
  }

  function transcriptText() {
    return state.lines.map((l) => `${labelOf(l)} : ${l.text}`).join("\n");
  }

  // ---------- Chrono ----------
  function startTimer() {
    state.startedAt = Date.now();
    state.timerId = setInterval(() => {
      const s = Math.floor((Date.now() - state.startedAt) / 1000);
      els.timer.textContent = `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
      els.timer.classList.toggle("late", s >= 7 * 60);
    }, 500);
  }
  function stopTimer() { clearInterval(state.timerId); }

  // ---------- Écoute ----------
  els.start.onclick = async () => {
    if (state.listening) return;
    els.start.disabled = true;
    try {
      if (state.mode === "deepgram") await startDeepgram();
      else await startBrowser();
      state.listening = true;
      els.stop.disabled = false;
      startTimer();
      try { state.wakeLock = await navigator.wakeLock?.request("screen"); } catch {}
    } catch (e) {
      els.start.disabled = false;
      setStatus("⚠️ " + (e.message || e));
    }
  };

  async function getMic() {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Micro inaccessible : ouvre la page via http://localhost:3000 dans Chrome.");
    }
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      throw new Error("Accès au micro refusé : autorise le micro (icône à gauche de l'adresse) puis réessaie.");
    }
  }

  function startDeepgram() {
    return new Promise(async (resolve, reject) => {
      let stream;
      try { stream = await getMic(); } catch (e) { return reject(e); }
      state.stream = stream;
      const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/transcription`);
      ws.binaryType = "arraybuffer";
      state.ws = ws;
      setStatus("Connexion à Deepgram…");

      ws.onopen = () => {
        const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((m) => window.MediaRecorder?.isTypeSupported?.(m));
        const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
        rec.ondataavailable = (e) => { if (e.data.size && ws.readyState === 1) ws.send(e.data); };
        rec.start(250);
        state.recorder = rec;
        resolve();
      };
      ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data);
        if (msg.type === "ready") setStatus("J'écoute (Deepgram)…", true);
        else if (msg.type === "transcript") {
          if (msg.isFinal) {
            msg.segments.forEach((s) => addFinal(s.speaker, s.text));
            els.interim.textContent = "";
          } else {
            els.interim.textContent = msg.segments.map((s) => s.text).join(" ");
          }
        } else if (msg.type === "error") {
          fallbackToBrowser(msg.message);
        }
      };
      ws.onerror = () => reject(new Error("Connexion au serveur local impossible."));
      ws.onclose = () => { if (state.onWsClosed) state.onWsClosed(); };
    });
  }

  async function fallbackToBrowser(reason) {
    cleanupDeepgram();
    if (!SpeechRec) {
      setStatus("⚠️ " + reason);
      return;
    }
    state.mode = "browser";
    els.mode.textContent = "Mode secours : micro du navigateur (voix non séparées)";
    els.mode.classList.add("warn");
    if (state.listening) {
      try { await startBrowser(); setStatus(`⚠️ ${reason} → bascule sur le micro du navigateur`, true); }
      catch (e) { setStatus("⚠️ " + e.message); }
    } else {
      setStatus(`⚠️ ${reason} → mode secours activé, reclique sur Démarrer.`);
    }
  }

  function cleanupDeepgram() {
    try { state.recorder?.state !== "inactive" && state.recorder?.stop(); } catch {}
    state.stream?.getTracks().forEach((t) => t.stop());
    try { state.ws?.close(); } catch {}
    state.recorder = null; state.stream = null; state.ws = null;
  }

  function startBrowser() {
    if (!SpeechRec) throw new Error("Ce navigateur ne sait pas transcrire : utilise Google Chrome (ou ajoute une clé Deepgram).");
    const recog = new SpeechRec();
    recog.lang = "fr-FR";
    recog.continuous = true;
    recog.interimResults = true;
    recog.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) addFinal(null, r[0].transcript);
        else interim += r[0].transcript;
      }
      els.interim.textContent = interim;
    };
    recog.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        setStatus("⚠️ Accès au micro refusé : autorise le micro puis réessaie.");
        state.listening = false;
      }
    };
    recog.onend = () => { if (state.listening && state.recog === recog) { try { recog.start(); } catch {} } };
    recog.start();
    state.recog = recog;
    setStatus("J'écoute (micro du navigateur)…", true);
  }

  async function stopListening() {
    state.listening = false;
    stopTimer();
    try { state.wakeLock?.release(); } catch {}
    if (state.recog) {
      const r = state.recog;
      state.recog = null;
      try { r.stop(); } catch {}
      await new Promise((ok) => setTimeout(ok, 600));
    }
    if (state.ws) {
      // On laisse Deepgram finir les derniers mots (2,5 s max)
      try { state.recorder?.stop(); } catch {}
      await new Promise((ok) => setTimeout(ok, 300));
      const closed = new Promise((ok) => { state.onWsClosed = ok; setTimeout(ok, 2500); });
      try { state.ws.send("stop"); } catch {}
      await closed;
      state.onWsClosed = null;
      cleanupDeepgram();
    }
    els.interim.textContent = "";
    els.stop.disabled = true;
    els.start.disabled = false;
  }

  // ---------- Stop et analyser ----------
  els.stop.onclick = async () => {
    els.stop.disabled = true;
    setStatus("Arrêt de l'écoute…");
    await stopListening();
    await analyze();
  };
  els.reanalyze.onclick = () => analyze();

  async function save(withDownload = false) {
    const transcript = transcriptText();
    try {
      const r = await fetch("/api/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transcript, analysis: state.analysis, filename: state.filename }),
      });
      const j = await r.json();
      if (j.ok) {
        state.filename = j.filename;
        els.saveInfo.textContent = `Sauvegardé : comptes-rendus/${j.filename}`;
      } else throw new Error(j.error);
    } catch (e) {
      els.saveInfo.textContent = "⚠️ Sauvegarde sur l'ordinateur impossible : " + e.message;
    }
    if (withDownload) {
      const md = `# Entretien de vente — Pharmacie Saint-Étienne\n\n## Analyse\n\n${state.analysis}\n\n## Transcription\n\n${transcript}\n`;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([md], { type: "text/markdown" }));
      a.download = state.filename || "entretien.md";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }
  }

  function renderAnalysis(text, done) {
    const cut = text.search(/\n\s*\**\s*2\s*[.)]\s*\**\s*SONCASE/i);
    let reform = cut === -1 ? text : text.slice(0, cut);
    const rest = cut === -1 ? "" : text.slice(cut);
    reform = reform.replace(/^\s*\**\s*1\s*[.)]\s*\**\s*REFORMULATION[^\n]*\n?/i, "").replace(/\*\*/g, "").trim();
    els.reformulation.textContent = reform;
    const html = escapeHtml(rest.replace(/\*\*/g, "").trim()).replace(
      /^\s*(#*\s*[2-4]\s*[.)]\s*[A-ZÀ-Ü][A-ZÀ-Ü\s]+)/gm,
      (m) => `<span class="sec">${m.replace(/#/g, "").trim()}</span>`
    );
    els.analysis.innerHTML = html;
    els.analysis.classList.toggle("cursor", !done);
    if (cut === -1 && !done) els.reformulation.classList.add("cursor");
    else els.reformulation.classList.remove("cursor");
  }

  async function analyze() {
    const transcript = transcriptText();
    if (!transcript.trim()) { setStatus("Rien à analyser : la transcription est vide."); return; }
    state.analysis = "";
    els.panel.classList.remove("hidden");
    els.reformulation.textContent = "";
    els.analysis.textContent = "";
    await save(); // la transcription est sauvegardée AVANT l'analyse
    setStatus("Analyse en cours…");
    els.panel.scrollIntoView({ behavior: "smooth", block: "start" });
    const t0 = Date.now();
    try {
      const r = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transcript, sansVoix: state.lines.every((l) => l.speaker === null && !l.name) }),
      });
      if (!r.ok) throw new Error(await r.text());
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        state.analysis += dec.decode(value, { stream: true });
        renderAnalysis(state.analysis, false);
      }
      renderAnalysis(state.analysis, true);
      setStatus(state.analysis.includes("ANALYSE EN ÉCHEC")
        ? "⚠️ Analyse en échec (transcription sauvegardée)"
        : `Analyse prête en ${Math.round((Date.now() - t0) / 1000)} s`);
    } catch (e) {
      state.analysis += `\n\n⚠️ ANALYSE EN ÉCHEC — ${e.message}\nLa transcription reste affichée et sauvegardée.`;
      renderAnalysis(state.analysis, true);
      setStatus("⚠️ Analyse en échec (transcription sauvegardée)");
    }
    await save();
  }

  // ---------- Boutons divers ----------
  els.copy.onclick = async () => {
    try { await navigator.clipboard.writeText(state.analysis); }
    catch {
      const t = document.createElement("textarea");
      t.value = state.analysis; document.body.append(t); t.select(); document.execCommand("copy"); t.remove();
    }
    els.copy.textContent = "✅ Copié !";
    setTimeout(() => (els.copy.textContent = "📋 Copier le compte rendu"), 1500);
  };
  els.save.onclick = () => save(true);

  els.reset.onclick = () => {
    if (state.listening) return;
    if (state.lines.length && !confirm("Effacer la transcription et le compte rendu ?")) return;
    state.lines = []; state.names = {}; state.analysis = ""; state.filename = null;
    els.transcript.innerHTML = '<p class="placeholder">Transcription effacée.</p>';
    els.voicesBar.classList.add("hidden");
    els.panel.classList.add("hidden");
    els.timer.textContent = "00:00";
    els.saveInfo.textContent = "";
    setStatus("");
  };

  els.example.onclick = async () => {
    if (state.listening) return;
    const txt = await (await fetch("/api/exemple")).text();
    state.lines = []; state.names = {}; state.filename = null;
    els.transcript.innerHTML = "";
    txt.split("\n").forEach((row) => {
      const m = row.match(/^([^:]{1,30})\s*:\s*(.+)$/);
      if (m) state.lines.push({ speaker: null, name: m[1].trim(), text: m[2].trim() });
    });
    renderTranscript();
    setStatus("Exemple chargé : clique sur « Relancer l'analyse » en bas.");
    els.panel.classList.remove("hidden");
    els.reformulation.textContent = "";
    els.analysis.textContent = "Clique sur « Relancer l'analyse » pour tester l'analyse.";
  };
})();
