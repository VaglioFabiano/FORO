/**
 * /api/documenti — proxy dell'Apps Script che crea i verbali su Google Drive (BACKEND.md §9, §12).
 *   GET  ?action=regolamento&id=                 → testo del Google Doc (cache CDN 5 min)   pubblico
 *   POST ?action=verbale { type, subtype, folderId } → { url }      livello ≤ 2
 * Il segreto dello script (APP_SECRET, o il vecchio VITE_APP_SECRET) lo legge solo il server: non arriva più nel browser.
 * Il regolamento passa dal server perché il browser del visitatore non contatti Google prima del consenso ai cookie.
 */
import { funzione, corpo, query, json, Errore, testo } from "./_db.js";
import { richiedi } from "./_auth.js";

const SCRIPT_URL = process.env.VITE_GOOGLE_SCRIPT_URL?.trim();
// stesso ripiego di client/src/dashboard/VerbaliAssemblea.tsx:32
// APP_SECRET (senza prefisso VITE_, quindi mai nel bundle del browser); VITE_APP_SECRET resta come ripiego
const APP_SECRET = (process.env.APP_SECRET || process.env.VITE_APP_SECRET)?.trim() || "ASSOCIAZIONE_FORO_2026";

/** solo il dominio, per il messaggio d'errore: il percorso dello script non va mostrato */
function host(u) {
  try {
    return new URL(u).host || "script";
  } catch {
    return "script";
  }
}

/** solo l'esportazione in testo di un Google Doc pubblico: l'id arriva dal link del CMS */
async function regolamento(id, res) {
  if (!/^[\w-]{20,80}$/.test(id)) throw new Errore(400, "Documento non valido.");
  const r = await fetch(`https://docs.google.com/document/d/${id}/export?format=txt`).catch(() => null);
  if (!r?.ok) {
    res.setHeader("cache-control", "no-store");
    return json(res, 502, { message: "Documento non raggiungibile." });
  }
  res.statusCode = 200;
  res.setHeader("content-type", "text/plain; charset=utf-8");
  res.setHeader("cache-control", "public, s-maxage=300, stale-while-revalidate=600");
  res.end(await r.text());
}

export default funzione(
  async (req, res) => {
    const { action, id } = query(req);
    if (req.method === "GET" && action === "regolamento") return regolamento(testo(id), res);
    if (req.method !== "POST" || action !== "verbale") throw new Errore(404, "Richiesta non riconosciuta.");
    await richiedi(req, 2);
    if (!SCRIPT_URL) throw new Errore(500, "Manca l'indirizzo dello script (VITE_GOOGLE_SCRIPT_URL).");
    const b = corpo(req);
    const type = testo(b.type);
    const folderId = testo(b.folderId);
    if (!type || !/^[\w-]{10,}$/.test(folderId)) throw new Errore(400, "Cartella o modello non validi.");
    // come faceva il browser: corpo JSON in text/plain. L'Apps Script esegue il POST e risponde 302 verso
    // script.googleusercontent.com, dove il risultato va letto con una GET semplice: il redirect lo seguiamo
    // a mano, così nessun corpo o header del POST arriva alla seconda richiesta.
    let r = await fetch(SCRIPT_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ type, subtype: testo(b.subtype) || "ordinaria", folderId, secret: APP_SECRET }),
      redirect: "manual",
    });
    for (let salti = 0; r.status >= 300 && r.status < 400 && salti < 5; salti++) {
      const dove = r.headers.get("location");
      if (!dove) break;
      r = await fetch(new URL(dove, r.url || SCRIPT_URL), { redirect: "manual" });
    }
    const grezzo = await r.text().catch(() => "");
    let data = {};
    try {
      data = JSON.parse(grezzo);
    } catch {
      /* risposta non JSON: di solito una pagina HTML di Google (accesso o errore dello script) */
    }
    if (!data.url) {
      // finisce nei log di Vercel: dice cosa ha risposto davvero lo script
      console.error("[verbale] script", r.status, r.url, grezzo.slice(0, 500));
      throw new Errore(502, data.error ? `Script di Google: ${data.error}` : `Lo script di Google non ha creato il documento (risposta ${r.status} da ${host(r.url)}).`);
    }
    return { url: data.url };
  },
  { metodi: "GET, POST" },
);
