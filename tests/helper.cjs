// Gemeinsame Helfer für die Tests: kleiner Webserver und nachgebaute Google-Dienste.

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };

function serve() {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(ROOT, p);
    if (!file.startsWith(ROOT) || !fs.existsSync(file)) {
      res.writeHead(404).end('not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// Führt den echten Apps-Script-Code aus, aber mit einem nachgebauten Google Drive.
function fakeGoogle(source) {
  const files = new Map();
  const props = new Map();
  let nextId = 1;
  const g = { files, props, calls: [], failDocs: false };

  const service = (kind, make) => ({
    create(name) {
      if (kind === 'doc' && g.failDocs) throw new Error('Docs nicht verfügbar');
      const file = Object.assign(make(), { id: `${kind}-${nextId++}`, kind, name });
      file.api.getId = () => file.id;
      file.api.getUrl = () => `https://docs.google.com/${kind}/d/${file.id}/edit`;
      files.set(file.id, file);
      return file.api;
    },
    openById(id) {
      if (kind === 'doc' && g.failDocs) throw new Error('Docs nicht verfügbar');
      if (!files.has(id)) throw new Error('Datei nicht gefunden');
      return files.get(id).api;
    },
    flush() {},
  });

  const makeSheet = () => {
    const cells = new Map();
    let maxRows = 1000;
    const sheet = {
      getMaxRows: () => maxRows,
      insertRowsAfter: (_, n) => (maxRows += n),
      getRange(row, col, rows, cols) {
        if (!(row >= 1 && col >= 1 && rows >= 1 && cols === 1) || row + rows - 1 > maxRows) throw new Error('Ungültiger Bereich');
        return {
          clearContent() {
            for (let r = row; r < row + rows; r++) cells.delete(`${r}/${col}`);
          },
          setValues(values) {
            if (values.length !== rows) throw new Error('Falsche Zeilenzahl');
            values.forEach(([v], i) => {
              if (v.length > 50000) throw new Error('Mehr als 50.000 Zeichen in einer Zelle');
              cells.set(`${row + i}/${col}`, v);
            });
          },
          getValues: () => Array.from({ length: rows }, (_, i) => [cells.get(`${row + i}/${col}`) ?? '']),
        };
      },
    };
    return { cells, api: { getSheets: () => [sheet] } };
  };
  const makeDoc = () => {
    const doc = { text: '' };
    doc.api = { getBody: () => ({ setText: (t) => (doc.text = t) }), saveAndClose() {} };
    return doc;
  };

  const context = vm.createContext({
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (text) => ({ text, setMimeType() { return this; } }),
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props.get(k) ?? null, setProperty: (k, v) => props.set(k, v) }) },
    SpreadsheetApp: service('sheet', makeSheet),
    DocumentApp: service('doc', makeDoc),
  });
  vm.runInContext(source, context);

  g.post = (body) => {
    const answer = context.doPost({ postData: { contents: body } }).text;
    g.calls.push({ action: JSON.parse(body).action, answer: JSON.parse(answer) });
    return answer;
  };
  g.docs = () => [...files.values()].filter((f) => f.kind === 'doc');
  g.sheets = () => [...files.values()].filter((f) => f.kind === 'sheet');
  return g;
}

module.exports = { serve, fakeGoogle };
