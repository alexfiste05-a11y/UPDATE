// Test rapide : lance le serveur, vérifie la page, puis l'analyse sur l'exemple.
// Usage : npm test
import { spawn } from "node:child_process";
import fs from "node:fs";

const PORT = 3999;
const base = `http://localhost:${PORT}`;
const ok = (m) => console.log("  ✅ " + m);
const ko = (m) => console.log("  ❌ " + m);
let echecs = 0;

const srv = spawn(process.execPath, ["server.js"], { env: { ...process.env, PORT: String(PORT) }, stdio: ["ignore", "pipe", "pipe"] });
let logs = "";
srv.stdout.on("data", (d) => (logs += d));
srv.stderr.on("data", (d) => (logs += d));

async function attendreServeur() {
  for (let i = 0; i < 50; i++) {
    try { await fetch(base + "/api/config"); return; } catch { await new Promise((r) => setTimeout(r, 200)); }
  }
  throw new Error("Le serveur ne démarre pas :\n" + logs);
}

try {
  console.log("\nTest de l'application Écoute Vente\n");
  await attendreServeur();

  const page = await (await fetch(base + "/")).text();
  page.includes("Démarrer l'écoute") && page.includes("Stop et analyser") && page.includes("Prévenez les participants")
    ? ok("La page s'ouvre (boutons + rappel légal présents)")
    : (echecs++, ko("La page ne contient pas les boutons attendus"));

  const cfg = await (await fetch(base + "/api/config")).json();
  cfg.deepgram ? ok("Clé Deepgram trouvée (voix séparées)") : console.log("  ⚠️  Pas de clé Deepgram : mode secours (micro de Chrome, voix non séparées)");
  cfg.claude ? ok(`Clé Claude trouvée (modèle ${cfg.model})`) : (echecs++, ko("Clé ANTHROPIC_API_KEY absente du fichier .env"));

  const transcript = fs.readFileSync("exemple-transcription.txt", "utf8");
  const save = await (await fetch(base + "/api/save", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ transcript, analysis: "(test)" }),
  })).json();
  if (save.ok) { ok("Sauvegarde .md OK"); fs.unlinkSync(save.path); } else { echecs++; ko("Sauvegarde impossible : " + save.error); }

  if (cfg.claude) {
    console.log("\n  Analyse de l'exemple en cours…\n");
    const t0 = Date.now();
    const r = await fetch(base + "/api/analyze", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ transcript }),
    });
    let premier = null, texte = "";
    const dec = new TextDecoder();
    for await (const chunk of r.body) {
      if (premier === null) premier = Date.now() - t0;
      const s = dec.decode(chunk, { stream: true });
      texte += s;
      process.stdout.write(s);
    }
    const total = (Date.now() - t0) / 1000;
    console.log("\n");
    if (texte.includes("ANALYSE EN ÉCHEC") || !/SONCASE/i.test(texte)) { echecs++; ko("L'analyse n'a pas fonctionné"); }
    else {
      ok(`Analyse reçue : premiers mots après ${(premier / 1000).toFixed(1)} s, terminée en ${total.toFixed(1)} s`);
      if (total > 30) console.log("  ⚠️  Plus de 30 s : mets ANALYSE_MODEL=claude-sonnet-5-5 dans .env (plus rapide).");
    }
  }
} catch (e) {
  echecs++;
  ko(e.message);
} finally {
  srv.kill();
  console.log(echecs ? `\n${echecs} problème(s) à corriger (voir le README).\n` : "\nTout est prêt pour demain ! 🎉\n");
  process.exitCode = echecs ? 1 : 0;
}
