// Automatisches Sichern: schickt jede Änderung an das Google-Konto des Nutzers
// und holt dort den neuesten Stand anderer Geräte ab.
// Gegenstück auf Google-Seite: google-script.js

import * as store from './store.js';
import { buildReport } from './report.js';
import { googleScript } from './google-script.js';

const WAIT_AFTER_CHANGE = 8000; // so lange nach der letzten Antwort warten …
const WAIT_AT_MOST = 45000; // … aber beim Durchlernen spätestens nach dieser Zeit sichern
const PULL_EVERY = 30000; // beim Zurückkehren in die App höchstens so oft nachsehen
const TIMEOUT = 90000;
const KEEPALIVE_LIMIT = 60000;

const MESSAGES = {
  offline: 'Kein Internet. Wird automatisch nachgeholt.',
  unreachable: 'Google ist gerade nicht erreichbar. Wird automatisch nachgeholt.',
  key: 'Der Zugangsschlüssel passt nicht mehr. Bitte die Verbindung neu einrichten.',
  notscript: 'Google hat unerwartet geantwortet. Wird automatisch noch einmal versucht.',
  old: 'Dieser Browser ist zu alt, um den Stand zu lesen. Bitte aktualisiere ihn.',
};

class SyncError extends Error {
  constructor(code, message) {
    super(message || MESSAGES[code] || 'Unbekannter Fehler');
    this.code = code;
  }
}

let phase = 'idle'; // idle | busy
let lastError = null;
let changes = 0;
let firstWaiting = 0;
let timer = null;
let retries = 0;
let lastPull = 0;
let running = null;
let onStatus = () => {};
let onData = () => {};

const state = () => store.getSyncState() || {};
const patch = (p) => store.saveSyncState({ ...state(), ...p });

export const isConnected = () => !!state().url;

export function getStatus() {
  const s = state();
  return { connected: !!s.url, busy: phase === 'busy', dirty: !!s.dirty, lastSync: s.lastSync || null, docUrl: s.docUrl || null, error: lastError };
}

// ---------- Übertragung ----------

async function pipe(bytes, transform) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(transform)).arrayBuffer());
}

function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const fromBase64 = (text) => Uint8Array.from(atob(text), (ch) => ch.charCodeAt(0));

async function pack(json) {
  const bytes = new TextEncoder().encode(json);
  if (typeof CompressionStream === 'undefined') return 'raw:' + toBase64(bytes);
  return 'gz:' + toBase64(await pipe(bytes, new CompressionStream('gzip')));
}

async function unpack(text) {
  const [, kind, body] = /^(gz|raw):(.*)$/s.exec(text) || [];
  if (!kind) throw new SyncError('notscript');
  let bytes = fromBase64(body);
  if (kind === 'gz') {
    if (typeof DecompressionStream === 'undefined') throw new SyncError('old');
    bytes = await pipe(bytes, new DecompressionStream('gzip'));
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}

async function call(target, body) {
  const ctl = new AbortController();
  const stop = setTimeout(() => ctl.abort(), TIMEOUT);
  let text;
  try {
    const payload = JSON.stringify({ ...body, key: target.key });
    // Ohne eigene Kopfzeilen, sonst lehnt Google die Anfrage aus dem Browser ab.
    const res = await fetch(target.url, {
      method: 'POST',
      body: payload,
      credentials: 'omit',
      signal: ctl.signal,
      // Wird die App gerade geschlossen, darf der Browser die Übertragung noch beenden.
      keepalive: document.visibilityState === 'hidden' && payload.length < KEEPALIVE_LIMIT,
    });
    text = await res.text();
  } catch {
    throw new SyncError(navigator.onLine === false ? 'offline' : 'unreachable');
  } finally {
    clearTimeout(stop);
  }
  let answer;
  try {
    answer = JSON.parse(text);
  } catch {
    throw new SyncError('notscript');
  }
  if (!answer.ok && answer.error !== 'conflict') {
    throw new SyncError(answer.error, answer.error === 'script' ? `Google meldet: ${answer.message}` : undefined);
  }
  return answer;
}

// ---------- Abgleich ----------

async function cycle(pullFirst) {
  let needPull = pullFirst;
  for (let i = 0; i < 6; i++) {
    const s = state();
    if (!s.url) return;
    if (needPull) {
      const answer = await call(s, { action: 'pull', rev: s.rev });
      let ahead = false;
      if (answer.data) {
        const result = await store.importData(await unpack(answer.data), { fromSync: true });
        ahead = result.ahead;
        if (result.changed) onData();
      } else if (answer.rev !== s.rev) ahead = true; // dort liegt noch nichts
      await patch({ rev: answer.rev, docUrl: answer.docUrl || s.docUrl || null, dirty: state().dirty || ahead, lastSync: Date.now() });
      lastPull = Date.now();
      needPull = false;
    }
    if (!state().dirty) return;

    const at = changes;
    const json = JSON.stringify(store.exportData());
    const report = buildReport(store.reportData());
    const answer = await call(state(), { action: 'push', rev: state().rev, data: await pack(json), report });
    if (answer.error === 'conflict') {
      needPull = true;
      continue;
    }
    const moreToDo = changes !== at || !!answer.docError;
    await patch({ rev: answer.rev, docUrl: answer.docUrl || state().docUrl || null, dirty: moreToDo, lastSync: Date.now() });
    if (answer.docError) throw new SyncError('script', `Deine Karten sind gesichert, aber das Dokument für Claude ließ sich nicht schreiben. Google meldet: ${answer.docError}`);
    if (moreToDo) schedule(WAIT_AFTER_CHANGE);
    return;
  }
  throw new SyncError('unreachable');
}

function run(pullFirst) {
  if (running) return running;
  clearTimeout(timer);
  timer = null;
  firstWaiting = 0;
  phase = 'busy';
  onStatus();
  running = cycle(pullFirst)
    .then(() => {
      lastError = null;
      retries = 0;
    })
    .catch((err) => {
      lastError = err instanceof SyncError ? err : new SyncError('app', 'Sichern fehlgeschlagen: ' + err.message);
      retries++;
      if (lastError.code !== 'key') schedule(Math.min(60000 * 2 ** (retries - 1), 15 * 60000));
      throw lastError;
    })
    .finally(() => {
      running = null;
      phase = 'idle';
      onStatus();
    });
  return running;
}

const quietly = (promise) => promise.catch(() => {}); // Der Fehler steht im Status.

function schedule(ms) {
  clearTimeout(timer);
  timer = setTimeout(() => quietly(run(false)), ms);
}

function changed() {
  changes++;
  const s = state();
  if (!s.url) return;
  if (!s.dirty) quietly(patch({ dirty: true }));
  const now = Date.now();
  if (!firstWaiting) firstWaiting = now;
  schedule(Math.max(0, Math.min(WAIT_AFTER_CHANGE, firstWaiting + WAIT_AT_MOST - now)));
  onStatus();
}

export const syncNow = () => run(true);

export function start({ status, data }) {
  onStatus = status;
  onData = data;
  store.setChangeListener(changed);
  const refresh = () => {
    if (!isConnected()) return;
    if (state().dirty || Date.now() - lastPull > PULL_EVERY) quietly(run(true));
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refresh();
    else if (isConnected() && state().dirty) quietly(run(false));
  });
  window.addEventListener('focus', refresh);
  window.addEventListener('online', refresh);
  refresh();
}

// ---------- Einrichten ----------

function newKey() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  return Array.from(crypto.getRandomValues(new Uint32Array(40)), (n) => abc[n % abc.length]).join('');
}

// Der Schlüssel bleibt gleich, bis die Verbindung steht, auch wenn die Seite neu geladen wird.
export async function prepareScript() {
  const s = state();
  const key = s.key || s.pendingKey || newKey();
  if (!s.key && !s.pendingKey) await patch({ pendingKey: key });
  return googleScript(key);
}

const CODE_PREFIX = 'LK1-';

export function connectionCode() {
  const s = state();
  if (!s.url) return '';
  return CODE_PREFIX + btoa(JSON.stringify([s.url, s.key])).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function parseUrl(text) {
  // Google zeigt neben der Adresse auch die „Bereitstellungs-ID“ an. Beides ist in Ordnung.
  if (/^AKfy[\w-]{20,}$/.test(text)) return `https://script.google.com/macros/s/${text}/exec`;
  const m = /^https:\/\/script\.google\.com\/(?:macros\/(?:u\/\d+\/)?|a\/(?:macros\/)?([\w.-]+)\/(?:macros\/)?)s\/([\w-]+)\/(exec|dev)\b/.exec(text);
  if (!m) return null;
  if (m[3] === 'dev') throw new Error('Das ist die Test-Adresse (sie endet mit /dev). Nimm bitte die Adresse, die mit /exec endet.');
  return m[1] ? `https://script.google.com/a/macros/${m[1]}/s/${m[2]}/exec` : `https://script.google.com/macros/s/${m[2]}/exec`;
}

export function parseConnection(input) {
  const text = String(input || '').trim().replace(/\s+/g, '');
  if (text.startsWith(CODE_PREFIX)) {
    try {
      const [url, key] = JSON.parse(atob(text.slice(CODE_PREFIX.length).replace(/-/g, '+').replace(/_/g, '/')));
      const checked = parseUrl(url);
      if (checked && typeof key === 'string') return { url: checked, key };
    } catch {
      /* Meldung unten */
    }
    throw new Error('Der Verbindungscode ist unvollständig. Bitte kopiere ihn auf dem anderen Gerät noch einmal ganz.');
  }
  const url = parseUrl(text);
  if (!url) throw new Error('Das ist nicht die richtige Adresse. Sie beginnt mit https://script.google.com/macros/s/ und endet mit /exec.');
  return { url, key: state().key || state().pendingKey };
}

export async function connect(input) {
  const target = parseConnection(input);
  try {
    await call(target, { action: 'pull', rev: 0 });
  } catch (err) {
    if (err.code === 'key') throw new Error('Die Adresse stimmt, aber der Code bei Google gehört zu einer anderen Einrichtung. Kopiere den Code aus Schritt 1 noch einmal zu Google und stelle ihn neu bereit.');
    if (err.code === 'unreachable' || err.code === 'notscript') {
      throw new Error('Google antwortet, lässt die App aber nicht hinein, oder die Adresse ist falsch. Meistens hilft: Bei Google muss als Zugriff „Jeder“ ausgewählt sein, nicht „Nur ich“ und nicht „Jeder mit Google-Konto“.');
    }
    throw err;
  }
  if (running) await quietly(running);
  await store.saveSyncState({ url: target.url, key: target.key, rev: 0, dirty: true });
  lastError = null;
  await run(true);
}

export async function disconnect() {
  clearTimeout(timer);
  const { key } = state();
  await store.saveSyncState({ pendingKey: key });
  lastError = null;
  onStatus();
}
