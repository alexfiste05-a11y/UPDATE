// Écoute Vente — petite application locale
// - relaie le micro du navigateur vers Deepgram (transcription FR + séparation des voix)
// - envoie la transcription à Claude et renvoie l'analyse en streaming
// - sauvegarde transcription + analyse dans comptes-rendus/*.md

import "dotenv/config";
import express from "express";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer, WebSocket } from "ws";
import Anthropic from "@anthropic-ai/sdk";

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const ANALYSE_MODEL = process.env.ANALYSE_MODEL || "claude-opus-5-5";
const ANALYSE_EFFORT = process.env.ANALYSE_EFFORT || "low";
const DEEPGRAM_URL = process.env.DEEPGRAM_URL || "wss://api.deepgram.com/v1/listen";
const DEEPGRAM_MODELS = [process.env.DEEPGRAM_MODEL || "nova-3", "nova-2"].filter(
  (m, i, a) => a.indexOf(m) === i
);
const SAVE_DIR = path.join(here, "comptes-rendus");
const SYSTEM_PROMPT = fs.readFileSync(path.join(here, "prompt-analyse.txt"), "utf8");

const hasKey = (name) => Boolean(process.env[name] && !process.env[name].includes("colle-ta-cle"));

const app = express();
app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(here, "public")));

// ---------- Configuration visible par la page ----------
app.get("/api/config", (_req, res) => {
  res.json({
    deepgram: hasKey("DEEPGRAM_API_KEY"),
    claude: hasKey("ANTHROPIC_API_KEY"),
    model: ANALYSE_MODEL,
  });
});

app.get("/api/exemple", (_req, res) => {
  res.type("text/plain").send(fs.readFileSync(path.join(here, "exemple-transcription.txt"), "utf8"));
});

// ---------- Analyse par Claude (streaming) ----------
let anthropic = null;
function getClient() {
  if (!anthropic) anthropic = new Anthropic(); // lit ANTHROPIC_API_KEY dans l'environnement (.env)
  return anthropic;
}

app.post("/api/analyze", async (req, res) => {
  const transcript = String(req.body?.transcript || "").trim();
  const sansVoix = Boolean(req.body?.sansVoix);
  if (!transcript) return res.status(400).type("text/plain").send("La transcription est vide.");
  if (!hasKey("ANTHROPIC_API_KEY")) {
    return res
      .status(400)
      .type("text/plain")
      .send("Clé ANTHROPIC_API_KEY absente du fichier .env : l'analyse est impossible (la transcription est gardée).");
  }

  res.writeHead(200, {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-cache",
    "X-Accel-Buffering": "no",
  });

  const consigne = sansVoix
    ? "Les voix n'ont PAS été séparées automatiquement : déduis qui parle (pharmacien ou vendeurs) d'après le contenu.\n\n"
    : "";
  const t0 = Date.now();
  try {
    const stream = getClient().beta.messages.stream({
      model: ANALYSE_MODEL,
      max_tokens: 16000,
      output_config: { effort: ANALYSE_EFFORT },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SYSTEM_PROMPT,
      messages: [
        {
          role: "user",
          content: `${consigne}TRANSCRIPTION DE LA PHASE DE DÉCOUVERTE :\n\n${transcript}`,
        },
      ],
    });

    for await (const event of stream) {
      if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
        res.write(event.delta.text);
      }
    }
    const final = await stream.finalMessage();
    if (final.stop_reason === "refusal") {
      res.write("\n\n⚠️ L'analyse a été refusée par le modèle. La transcription reste sauvegardée.");
    } else if (final.stop_reason === "max_tokens") {
      res.write("\n\n⚠️ Réponse coupée (trop longue).");
    }
    console.log(`Analyse terminée en ${((Date.now() - t0) / 1000).toFixed(1)} s (${final.model})`);
  } catch (error) {
    let msg;
    if (error instanceof Anthropic.AuthenticationError) msg = "Clé ANTHROPIC_API_KEY refusée : vérifie-la dans le fichier .env.";
    else if (error instanceof Anthropic.PermissionDeniedError) msg = "Accès refusé par l'API Claude (crédits ou droits du compte).";
    else if (error instanceof Anthropic.NotFoundError) msg = `Modèle « ${ANALYSE_MODEL} » introuvable : vérifie ANALYSE_MODEL dans .env.`;
    else if (error instanceof Anthropic.RateLimitError) msg = "Trop de demandes ou crédits épuisés : réessaie dans quelques secondes.";
    else if (error instanceof Anthropic.BadRequestError) msg = `Requête refusée : ${error.message}`;
    else if (error instanceof Anthropic.APIConnectionError) msg = "Pas de connexion à l'API Claude (vérifie Internet).";
    else if (error instanceof Anthropic.APIError) msg = `Erreur de l'API Claude (${error.status}) : ${error.message}`;
    else msg = `Erreur : ${error?.message || error}`;
    console.error("Analyse en échec :", msg);
    res.write(`\n\n⚠️ ANALYSE EN ÉCHEC — ${msg}\nLa transcription reste affichée et sauvegardée.`);
  }
  res.end();
});

// ---------- Sauvegarde .md ----------
function nomFichier() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `entretien_${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}h${p(d.getMinutes())}-${p(d.getSeconds())}.md`;
}

app.post("/api/save", (req, res) => {
  const { transcript = "", analysis = "", filename } = req.body || {};
  const name =
    typeof filename === "string" && /^entretien_[\w-]+\.md$/.test(filename) ? filename : nomFichier();
  const date = new Date().toLocaleString("fr-FR");
  const md =
    `# Entretien de vente — Pharmacie Saint-Étienne\n\n_Enregistré le ${date}_\n\n` +
    `## Analyse\n\n${analysis.trim() || "_(pas encore d'analyse)_"}\n\n` +
    `## Transcription de la découverte\n\n${transcript.trim() || "_(vide)_"}\n`;
  try {
    fs.mkdirSync(SAVE_DIR, { recursive: true });
    fs.writeFileSync(path.join(SAVE_DIR, name), md, "utf8");
    res.json({ ok: true, filename: name, path: path.join(SAVE_DIR, name) });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// ---------- Relais micro -> Deepgram ----------
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: "/ws/transcription" });

function deepgramUrl(model) {
  const params = new URLSearchParams({
    model,
    language: "fr",
    diarize: "true",
    punctuate: "true",
    smart_format: "true",
    interim_results: "true",
    endpointing: "300",
    utterance_end_ms: "1000",
  });
  return `${DEEPGRAM_URL}?${params}`;
}

wss.on("connection", (client) => {
  const send = (obj) => client.readyState === WebSocket.OPEN && client.send(JSON.stringify(obj));
  if (!hasKey("DEEPGRAM_API_KEY")) {
    send({ type: "error", message: "Clé DEEPGRAM_API_KEY absente du fichier .env." });
    return client.close();
  }

  let dg = null;
  let ready = false;
  let closed = false;
  const pending = []; // audio reçu avant que Deepgram soit prêt
  let keepAlive = null;

  function connect(modelIndex) {
    const model = DEEPGRAM_MODELS[modelIndex];
    dg = new WebSocket(deepgramUrl(model), {
      headers: { Authorization: `Token ${process.env.DEEPGRAM_API_KEY}` },
    });

    dg.on("open", () => {
      ready = true;
      console.log(`Deepgram connecté (modèle ${model}, français, séparation des voix)`);
      send({ type: "ready", model });
      while (pending.length) dg.send(pending.shift());
      keepAlive = setInterval(() => dg.readyState === WebSocket.OPEN && dg.send(JSON.stringify({ type: "KeepAlive" })), 8000);
    });

    dg.on("unexpected-response", (_req, response) => {
      const status = response.statusCode;
      if (status === 400 && modelIndex + 1 < DEEPGRAM_MODELS.length) {
        console.warn(`Deepgram refuse le modèle ${model} en français, essai avec ${DEEPGRAM_MODELS[modelIndex + 1]}…`);
        return connect(modelIndex + 1);
      }
      const message =
        status === 401 || status === 403
          ? "Clé Deepgram refusée : vérifie DEEPGRAM_API_KEY dans .env."
          : status === 402
          ? "Crédit Deepgram épuisé."
          : `Deepgram a refusé la connexion (code ${status}).`;
      console.error(message);
      send({ type: "error", message });
      client.close();
    });

    dg.on("message", (data) => {
      let msg;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        return;
      }
      if (msg.type !== "Results") return;
      const alt = msg.channel?.alternatives?.[0];
      if (!alt || !alt.transcript) return;
      // Regroupe les mots consécutifs d'une même voix
      const segments = [];
      for (const w of alt.words || []) {
        const speaker = Number.isInteger(w.speaker) ? w.speaker : 0;
        const word = w.punctuated_word || w.word;
        const last = segments[segments.length - 1];
        if (last && last.speaker === speaker) last.text += " " + word;
        else segments.push({ speaker, text: word });
      }
      if (!segments.length) segments.push({ speaker: 0, text: alt.transcript });
      send({ type: "transcript", isFinal: Boolean(msg.is_final), segments });
    });

    dg.on("error", (e) => {
      if (!ready) return; // géré par unexpected-response
      console.error("Erreur Deepgram :", e.message);
      send({ type: "error", message: "Connexion Deepgram perdue : " + e.message });
    });

    dg.on("close", () => {
      clearInterval(keepAlive);
      if (ready) {
        send({ type: "closed" });
        if (!closed) client.close();
      }
    });
  }

  connect(0);

  client.on("message", (data, isBinary) => {
    if (!isBinary) {
      // message de contrôle : fin de l'écoute
      if (data.toString() === "stop" && dg?.readyState === WebSocket.OPEN) {
        dg.send(JSON.stringify({ type: "CloseStream" }));
      }
      return;
    }
    if (ready && dg.readyState === WebSocket.OPEN) dg.send(data);
    else pending.push(data);
  });

  client.on("close", () => {
    closed = true;
    clearInterval(keepAlive);
    if (dg && dg.readyState === WebSocket.OPEN) dg.send(JSON.stringify({ type: "CloseStream" }));
  });
});

server.listen(PORT, () => {
  const ok = (b) => (b ? "OK" : "ABSENTE");
  console.log("\n=========================================");
  console.log("  Écoute Vente est lancé !");
  console.log(`  Ouvre ce lien dans Chrome : http://localhost:${PORT}`);
  console.log("=========================================");
  console.log(`  Clé Deepgram  : ${ok(hasKey("DEEPGRAM_API_KEY"))}${hasKey("DEEPGRAM_API_KEY") ? "" : "  -> mode secours (micro du navigateur, sans séparation des voix)"}`);
  console.log(`  Clé Claude    : ${ok(hasKey("ANTHROPIC_API_KEY"))}  (modèle ${ANALYSE_MODEL})`);
  console.log("  Pour arrêter : Ctrl + C\n");
});
