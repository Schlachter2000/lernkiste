// Der kleine Baustein, der im Google-Konto des Nutzers läuft (Google Apps Script).
// Die App zeigt diesen Code bei der Einrichtung zum Kopieren an.
// Er legt zwei Dateien in Google Drive an:
//   1. „Lernkiste – Lernstand“: lesbarer Text für Claude
//   2. „Lernkiste – Abgleich“: alle Karten, damit mehrere Geräte denselben Stand haben

export const DOC_NAME = 'Lernkiste – Lernstand';
export const DATA_NAME = 'Lernkiste – Abgleich (bitte nicht ändern)';

const SOURCE = `// Lernkiste: sichert deinen Lernstand in deinem eigenen Google-Konto.
// Du musst hier nichts ändern. Gib diesen Code nicht weiter, er enthält deinen Zugangsschlüssel.

const KEY = '__KEY__';
const DOC_NAME = '__DOC_NAME__';
const DATA_NAME = '__DATA_NAME__';
const CHUNK = 45000; // Eine Tabellenzelle fasst höchstens 50.000 Zeichen.

function doGet() {
  return ContentService.createTextOutput('Die Lernkiste-Verbindung läuft. Du kannst diese Seite schließen.');
}

function doPost(e) {
  let answer;
  try {
    answer = handle(JSON.parse(e.postData.contents));
  } catch (err) {
    answer = { ok: false, error: 'script', message: String((err && err.message) || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(answer)).setMimeType(ContentService.MimeType.JSON);
}

function handle(req) {
  if (!req || req.key !== KEY) return { ok: false, error: 'key' };
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const state = JSON.parse(PropertiesService.getScriptProperties().getProperty('state') || '{"rev":0}');
    if (req.action === 'pull') return pull(req, state);
    if (req.action === 'push') return push(req, state);
    return { ok: false, error: 'action' };
  } finally {
    lock.releaseLock();
  }
}

function pull(req, state) {
  const answer = { ok: true, rev: state.rev, docUrl: state.docUrl || null, data: null };
  if (state.rev > 0 && req.rev !== state.rev) {
    const sheet = openFile(state, 'data').getSheets()[0];
    if (state.rows) {
      const cells = sheet.getRange(1, state.slot, state.rows, 1).getValues();
      answer.data = cells.map((row) => String(row[0]).slice(1)).join('');
    }
  }
  return answer;
}

function push(req, state) {
  // Ein anderes Gerät war schneller: Die App holt sich erst dessen Stand.
  if (req.rev !== state.rev) return { ok: false, error: 'conflict', rev: state.rev };

  const sheet = openFile(state, 'data').getSheets()[0];
  const rows = [];
  for (let i = 0; i < req.data.length; i += CHUNK) rows.push(['|' + req.data.slice(i, i + CHUNK)]);
  // Abwechselnd Spalte A und B: Der vorige Stand bleibt heil, falls beim Schreiben etwas schiefgeht.
  const slot = state.slot === 1 ? 2 : 1;
  if (rows.length > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), rows.length - sheet.getMaxRows());
  sheet.getRange(1, slot, sheet.getMaxRows(), 1).clearContent();
  sheet.getRange(1, slot, rows.length, 1).setValues(rows);
  SpreadsheetApp.flush();
  state.slot = slot;
  state.rows = rows.length;
  state.rev += 1;
  save(state);

  const answer = { ok: true, rev: state.rev };
  try {
    const doc = openFile(state, 'doc');
    doc.getBody().setText(req.report);
    doc.saveAndClose();
  } catch (err) {
    answer.docError = String((err && err.message) || err);
  }
  answer.docUrl = state.docUrl || null;
  return answer;
}

// Öffnet eine der beiden Dateien und legt sie beim ersten Mal an.
// Lässt sie sich dreimal hintereinander nicht öffnen, wurde sie wohl gelöscht: dann neu anlegen.
function openFile(state, kind) {
  const service = kind === 'doc' ? DocumentApp : SpreadsheetApp;
  if (state[kind + 'Id']) {
    try {
      const found = service.openById(state[kind + 'Id']);
      if (state[kind + 'Fails']) {
        state[kind + 'Fails'] = 0;
        save(state);
      }
      return found;
    } catch (err) {
      state[kind + 'Fails'] = (state[kind + 'Fails'] || 0) + 1;
      if (state[kind + 'Fails'] < 3) {
        save(state);
        throw err;
      }
    }
  }
  const made = service.create(kind === 'doc' ? DOC_NAME : DATA_NAME);
  state[kind + 'Id'] = made.getId();
  state[kind + 'Url'] = made.getUrl();
  state[kind + 'Fails'] = 0;
  if (kind === 'data') state.rows = 0;
  save(state);
  return made;
}

function save(state) {
  PropertiesService.getScriptProperties().setProperty('state', JSON.stringify(state));
}
`;

export function googleScript(key) {
  if (!/^[A-Za-z0-9]{20,}$/.test(key)) throw new Error('Ungültiger Schlüssel');
  return SOURCE.replace('__KEY__', key).replace('__DOC_NAME__', DOC_NAME).replace('__DATA_NAME__', DATA_NAME);
}
