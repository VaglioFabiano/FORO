/**
 * Apps Script che crea i verbali nella cartella Google Drive dell'associazione.
 * Lo chiama solo il server del sito (vetrina/api/documenti.js), mai il browser.
 *
 * Riceve (POST, corpo JSON):  { type: "direttivo" | "assemblea", subtype: "ordinaria" | "straordinaria", folderId, secret }
 * Risponde:                    { url }   oppure   { error }
 *
 * Installazione (account associazioneforo@gmail.com):
 *  1. script.google.com → Nuovo progetto → incolla questo file al posto di Codice.gs → Salva.
 *  2. Impostazioni progetto (ingranaggio) → Proprietà script → aggiungi:
 *       APP_SECRET           = lo stesso valore di APP_SECRET su Vercel        (obbligatoria)
 *       MODELLO_DIRETTIVO    = ID del documento modello del direttivo          (facoltativa)
 *       MODELLO_ORDINARIA    = ID del modello di assemblea ordinaria           (facoltativa)
 *       MODELLO_STRAORDINARIA= ID del modello di assemblea straordinaria       (facoltativa)
 *     Senza modello, lo script scrive da solo un verbale predefinito.
 *  3. Esegui il deployment → Nuovo deployment → ⚙️ App web → Esegui come: Io → Chi ha accesso: Chiunque.
 *  4. L'URL /exec va in VITE_GOOGLE_SCRIPT_URL su Vercel, poi Redeploy.
 *  Per modificare lo script senza cambiare URL: Gestisci deployment → matita → Versione: Nuova versione.
 */

const FUSO = "Europe/Rome";

function doPost(e) {
  try {
    const dati = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    const segreto = PropertiesService.getScriptProperties().getProperty("APP_SECRET");
    if (!segreto || dati.secret !== segreto) return risposta({ error: "Non autorizzato." });

    const tipo = dati.type === "assemblea" ? "assemblea" : dati.type === "direttivo" ? "direttivo" : null;
    if (!tipo) return risposta({ error: "Tipo di verbale non valido." });
    const sottotipo = dati.subtype === "straordinaria" ? "straordinaria" : "ordinaria";
    if (!/^[\w-]{10,}$/.test(String(dati.folderId || ""))) return risposta({ error: "Cartella non valida." });

    const cartella = DriveApp.getFolderById(dati.folderId);
    const oggi = Utilities.formatDate(new Date(), FUSO, "dd-MM-yyyy");
    const titolo =
      tipo === "direttivo"
        ? `Verbale consiglio direttivo ${oggi}`
        : `Verbale assemblea ${sottotipo} ${oggi}`; 

    const chiaveModello =
      tipo === "direttivo" ? "MODELLO_DIRETTIVO" : sottotipo === "straordinaria" ? "MODELLO_STRAORDINARIA" : "MODELLO_ORDINARIA";
    const idModello = PropertiesService.getScriptProperties().getProperty(chiaveModello);

    let id;
    if (idModello) {
      // copia del modello, con i segnaposto {{DATA}} e {{TIPO}} sostituiti
      id = DriveApp.getFileById(idModello).makeCopy(titolo, cartella).getId();
      const corpo = DocumentApp.openById(id).getBody();
      corpo.replaceText("\\{\\{DATA\\}\\}", Utilities.formatDate(new Date(), FUSO, "dd/MM/yyyy"));
      corpo.replaceText("\\{\\{TIPO\\}\\}", sottotipo);
    } else {
      const doc = DocumentApp.create(titolo);
      scriviPredefinito(doc.getBody(), tipo, sottotipo);
      doc.saveAndClose();
      id = doc.getId();
      DriveApp.getFileById(id).moveTo(cartella);
    }
    return risposta({ url: `https://docs.google.com/document/d/${id}/edit` });
  } catch (err) {
    console.error(err);
    return risposta({ error: "Errore nello script: " + (err && err.message ? err.message : err) });
  }
}

/** risponde alla GET con un controllo di stato: serve a verificare l'URL, non crea niente */
function doGet() {
  return risposta({ ok: true, servizio: "verbali FORO" });
}

function risposta(oggetto) {
  return ContentService.createTextOutput(JSON.stringify(oggetto)).setMimeType(ContentService.MimeType.JSON);
}

/** verbale predefinito, da completare a mano */
function scriviPredefinito(corpo, tipo, sottotipo) {
  const data = Utilities.formatDate(new Date(), FUSO, "dd/MM/yyyy");
  const organo = tipo === "direttivo" ? "del Consiglio Direttivo" : `dell'Assemblea ${sottotipo} delle persone socie`;
  const H = DocumentApp.ParagraphHeading;

  corpo.clear();
  corpo.appendParagraph("Associazione FORO ETS").setHeading(H.SUBTITLE).setAlignment(DocumentApp.HorizontalAlignment.CENTER);
  corpo.appendParagraph(`Verbale ${organo}`).setHeading(H.TITLE).setAlignment(DocumentApp.HorizontalAlignment.CENTER);

  corpo.appendParagraph(
    `Il giorno ${data}, alle ore ____, presso ______________________ (oppure in collegamento telematico), ` +
      `si è riunit${tipo === "direttivo" ? "o il Consiglio Direttivo" : `a l'Assemblea ${sottotipo} delle persone socie`} ` +
      `dell'Associazione FORO ETS, ${tipo === "direttivo" ? "regolarmente convocato" : "regolarmente convocata"}, ` +
      "per discutere e deliberare sul seguente ordine del giorno:",
  );
  corpo.appendListItem("______________________").setGlyphType(DocumentApp.GlyphType.NUMBER);
  corpo.appendListItem("______________________").setGlyphType(DocumentApp.GlyphType.NUMBER);
  corpo.appendListItem("Varie ed eventuali").setGlyphType(DocumentApp.GlyphType.NUMBER);

  corpo.appendParagraph("Presenti").setHeading(H.HEADING2);
  corpo.appendParagraph(
    tipo === "direttivo"
      ? "Consiglieri presenti: ______________________\nConsiglieri assenti: ______________________"
      : "Persone socie presenti: ____ (di cui ____ per delega), su ____ aventi diritto di voto.",
  );
  corpo.appendParagraph(
    "Presiede la riunione ______________________, che nomina segretario/a ______________________. " +
      `Constatata la validità della riunione${tipo === "assemblea" && sottotipo === "straordinaria" ? " secondo il quorum previsto dallo Statuto per l'assemblea straordinaria" : ""}, si passa alla trattazione dell'ordine del giorno.`,
  );

  corpo.appendParagraph("Discussione e delibere").setHeading(H.HEADING2);
  corpo.appendParagraph("1. ______________________").setHeading(H.HEADING3);
  corpo.appendParagraph("Discussione: …\nDelibera: … (favorevoli ____, contrari ____, astenuti ____)");
  corpo.appendParagraph("2. ______________________").setHeading(H.HEADING3);
  corpo.appendParagraph("Discussione: …\nDelibera: … (favorevoli ____, contrari ____, astenuti ____)");
  corpo.appendParagraph("Varie ed eventuali").setHeading(H.HEADING3);
  corpo.appendParagraph("…");

  corpo.appendParagraph("Chiusura").setHeading(H.HEADING2);
  corpo.appendParagraph(
    "Non essendovi altro da deliberare, la riunione si chiude alle ore ____. Del che è verbale, letto, approvato e sottoscritto.",
  );
  corpo.appendParagraph("\nIl/La Presidente\t\t\t\t\tIl/La Segretario/a\n______________________\t\t\t______________________");
}
