// Datenhaltung: alles liegt im Arbeitsspeicher und wird bei jeder Änderung
// zusätzlich in der Browser-Datenbank (IndexedDB) gespeichert.

import { getAll, write as writeDb } from './db.js';
import { newSrs, preview, configure, startOfDay, State } from './scheduler.js';

const decks = new Map();
const cards = new Map();
let reviews = [];
let settings = { retention: 0.9, maxInterval: 36500, defaultNewPerDay: 20 };
let tombstones = {}; // id -> Zeitpunkt der Löschung (wichtig für den Abgleich zwischen Geräten)
let lastBackup = null;
let syncState = null; // Verbindung zum automatischen Sichern, siehe sync.js

// Wer hier zuhört, erfährt von jeder Änderung an Stapeln, Karten und Antworten.
let onChange = () => {};
export function setChangeListener(fn) {
  onChange = fn;
}

async function write(ops) {
  await writeDb(ops);
  onChange();
}

export const DEFAULT_NEW_PER_DAY = 20;

export function uid() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

const metaPut = (key, value) => ({ store: 'meta', put: { key, value } });

export async function load() {
  const [d, c, r, m] = await Promise.all([getAll('decks'), getAll('cards'), getAll('reviews'), getAll('meta')]);
  decks.clear();
  cards.clear();
  d.forEach((x) => decks.set(x.id, x));
  c.forEach((x) => cards.set(x.id, x));
  reviews = r.sort((a, b) => a.reviewedAt - b.reviewedAt);
  for (const { key, value } of m) {
    if (key === 'settings') settings = { ...settings, ...value };
    if (key === 'tombstones') tombstones = value || {};
    if (key === 'lastBackup') lastBackup = value;
    if (key === 'sync') syncState = value;
  }
  configure(settings);
}

// Bittet den Browser, die Daten nicht automatisch zu löschen, wenn der Speicher knapp wird.
export async function requestPersist() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) {
      await navigator.storage.persist();
    }
  } catch {
    /* nicht schlimm */
  }
}

// ---------- Stapel ----------

const collator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });

export function getDecks() {
  return [...decks.values()].sort((a, b) => collator.compare(a.name, b.name));
}
export const getDeck = (id) => decks.get(id);

export function cardsOf(deckId) {
  const out = [];
  for (const c of cards.values()) if (c.deckId === deckId) out.push(c);
  return out;
}

export async function createDeck(name) {
  const now = Date.now();
  const deck = { id: uid(), name: name.trim(), created: now, updated: now, newPerDay: settings.defaultNewPerDay ?? DEFAULT_NEW_PER_DAY };
  decks.set(deck.id, deck);
  await write([{ store: 'decks', put: deck }]);
  requestPersist();
  return deck;
}

export async function updateDeck(id, patch) {
  const deck = { ...decks.get(id), ...patch, updated: Date.now() };
  decks.set(id, deck);
  await write([{ store: 'decks', put: deck }]);
  return deck;
}

export async function deleteDeck(id) {
  const now = Date.now();
  const ops = [{ store: 'decks', del: id }];
  tombstones[id] = now;
  for (const c of cardsOf(id)) {
    cards.delete(c.id);
    tombstones[c.id] = now;
    ops.push({ store: 'cards', del: c.id });
  }
  const keep = [];
  for (const r of reviews) {
    if (r.deckId === id) ops.push({ store: 'reviews', del: r.id });
    else keep.push(r);
  }
  reviews = keep;
  decks.delete(id);
  ops.push(metaPut('tombstones', tombstones));
  await write(ops);
}

// ---------- Karten ----------

export const getCard = (id) => cards.get(id);

function makeCard(deckId, front, back, created) {
  return { id: uid(), deckId, front, back, created, updated: created, suspended: false, srs: newSrs(created) };
}

// pairs: [{front, back}] ; reverse: zusätzlich umgekehrte Karte anlegen
export async function addCards(deckId, pairs, { reverse = false } = {}) {
  let t = Date.now();
  const made = [];
  for (const { front, back } of pairs) {
    made.push(makeCard(deckId, front, back, t++));
    if (reverse) made.push(makeCard(deckId, back, front, t++));
  }
  made.forEach((c) => cards.set(c.id, c));
  await write(made.map((c) => ({ store: 'cards', put: c })));
  requestPersist();
  return made;
}

export async function updateCard(id, patch) {
  const card = { ...cards.get(id), ...patch, updated: Date.now() };
  cards.set(id, card);
  await write([{ store: 'cards', put: card }]);
  return card;
}

export async function resetCard(id) {
  return updateCard(id, { srs: newSrs(Date.now()) });
}

export async function deleteCard(id) {
  const ops = [{ store: 'cards', del: id }];
  cards.delete(id);
  tombstones[id] = Date.now();
  const keep = [];
  for (const r of reviews) {
    if (r.cardId === id) ops.push({ store: 'reviews', del: r.id });
    else keep.push(r);
  }
  reviews = keep;
  ops.push(metaPut('tombstones', tombstones));
  await write(ops);
}

// ---------- Lernen ----------

// Speichert eine Antwort und gibt zurück, was man zum Rückgängigmachen braucht.
export async function answer(cardId, rating, now = Date.now(), previewed = null) {
  const before = cards.get(cardId);
  const nextSrs = (previewed || preview(before.srs, now))[rating];
  const card = { ...before, srs: nextSrs, updated: now };
  const review = {
    id: uid(),
    cardId,
    deckId: before.deckId,
    rating,
    stateBefore: before.srs.state,
    reviewedAt: now,
    scheduledDays: nextSrs.scheduled_days,
  };
  cards.set(cardId, card);
  reviews.push(review);
  await write([
    { store: 'cards', put: card },
    { store: 'reviews', put: review },
  ]);
  return { before, reviewId: review.id };
}

export async function undo({ before, reviewId }) {
  const restored = { ...before, updated: Date.now() };
  cards.set(before.id, restored);
  reviews = reviews.filter((r) => r.id !== reviewId);
  tombstones[reviewId] = Date.now(); // sonst käme die Antwort beim Abgleich zurück
  await write([
    { store: 'cards', put: restored },
    { store: 'reviews', del: reviewId },
    metaPut('tombstones', tombstones),
  ]);
  return restored;
}

export function newIntroducedToday(deckId, now = Date.now()) {
  const start = startOfDay(now);
  let n = 0;
  for (let i = reviews.length - 1; i >= 0; i--) {
    const r = reviews[i];
    if (r.reviewedAt < start) break;
    if (r.deckId === deckId && r.stateBefore === State.New) n++;
  }
  return n;
}

export function newLimitLeft(deckId, now = Date.now()) {
  const deck = decks.get(deckId);
  const perDay = deck?.newPerDay ?? DEFAULT_NEW_PER_DAY;
  const extra = deck?.extraNewDay === startOfDay(now) ? deck.extraNew || 0 : 0;
  return Math.max(0, perDay + extra - newIntroducedToday(deckId, now));
}

// Schaltet nur für heute zusätzliche neue Karten frei.
export async function allowMoreNew(deckId, n, now = Date.now()) {
  const deck = decks.get(deckId);
  const today = startOfDay(now);
  const extra = (deck.extraNewDay === today ? deck.extraNew || 0 : 0) + n;
  // Absichtlich ohne "updated" zu ändern: das ist keine Änderung, die auf andere Geräte muss.
  const next = { ...deck, extraNewDay: today, extraNew: extra };
  decks.set(deckId, next);
  await writeDb([{ store: 'decks', put: next }]);
}

export function reviewsToday(now = Date.now(), deckId = null) {
  const start = startOfDay(now);
  let n = 0;
  for (let i = reviews.length - 1; i >= 0; i--) {
    const r = reviews[i];
    if (r.reviewedAt < start) break;
    if (!deckId || r.deckId === deckId) n++;
  }
  return n;
}

// Lerntage in Folge (heute zählt mit, sobald heute gelernt wurde)
export function streakDays(now = Date.now()) {
  const days = new Set(reviews.map((r) => startOfDay(r.reviewedAt)));
  let day = startOfDay(now);
  if (!days.has(day)) day = startOfDay(day - 1);
  let n = 0;
  while (days.has(day)) {
    n++;
    day = startOfDay(day - 1);
  }
  return n;
}

// ---------- Einstellungen ----------

export const getSettings = () => ({ ...settings });

export async function saveSettings(patch) {
  settings = { ...settings, ...patch };
  configure(settings);
  await write([metaPut('settings', settings)]);
}

export const getLastBackup = () => lastBackup;

// Der Zugang zum automatischen Sichern bleibt auf diesem Gerät und steht in keiner Sicherungsdatei.
export const getSyncState = () => syncState;
export async function saveSyncState(value) {
  syncState = value;
  await writeDb([metaPut('sync', value)]);
}

export function oldestCardAt() {
  let min = null;
  for (const c of cards.values()) if (min === null || c.created < min) min = c.created;
  return min;
}

export const reportData = () => ({ decks: getDecks(), cards: [...cards.values()], reviews });

export const stats = () => ({ decks: decks.size, cards: cards.size, reviews: reviews.length });

// ---------- Sichern & Laden ----------

export function exportData() {
  return {
    app: 'lernkiste',
    format: 1,
    exportedAt: new Date().toISOString(),
    settings,
    decks: [...decks.values()],
    cards: [...cards.values()],
    reviews,
    tombstones,
  };
}

export async function markBackedUp() {
  lastBackup = Date.now();
  await writeDb([metaPut('lastBackup', lastBackup)]);
}

function looksLikeCard(c) {
  return c && typeof c.id === 'string' && typeof c.deckId === 'string' && c.srs && typeof c.srs.due === 'number';
}

// Gibt es auf diesem Gerät etwas, das in den anderen Daten fehlt oder dort älter ist?
function localIsAhead(data) {
  const newer = (mine, theirs) => {
    const times = new Map((theirs || []).map((x) => [x?.id, x?.updated || 0]));
    return [...mine.values()].some((x) => !times.has(x.id) || (x.updated || 0) > times.get(x.id));
  };
  const theirTomb = data.tombstones || {};
  const theirReviews = new Set((data.reviews || []).map((r) => r?.id));
  return (
    newer(decks, data.decks) ||
    newer(cards, data.cards) ||
    reviews.some((r) => !theirReviews.has(r.id) && !theirTomb[r.id]) ||
    Object.keys(tombstones).some((id) => !theirTomb[id])
  );
}

// Führt eine Sicherung mit den Daten auf diesem Gerät zusammen.
// Pro Stapel und Karte gewinnt jeweils die neuere Version.
// fromSync: Die Daten kommen aus dem automatischen Abgleich, also nicht als neue Änderung melden.
export async function importData(data, { fromSync = false } = {}) {
  if (!data || data.app !== 'lernkiste' || !Array.isArray(data.decks) || !Array.isArray(data.cards)) {
    throw new Error('Diese Datei ist keine Lernkiste-Sicherung.');
  }
  const ops = [];
  const summary = { decksAdded: 0, cardsAdded: 0, cardsUpdated: 0, removed: 0, ahead: localIsAhead(data) };

  // Löschungen vom anderen Gerät übernehmen
  const incomingTomb = data.tombstones || {};
  for (const [id, time] of Object.entries(incomingTomb)) {
    if (!tombstones[id] || tombstones[id] < time) tombstones[id] = time;
  }
  const deadAt = (id) => tombstones[id] || 0;

  for (const d of data.decks) {
    if (!d || typeof d.id !== 'string' || typeof d.name !== 'string') continue;
    if (deadAt(d.id) >= (d.updated || 0)) continue;
    const local = decks.get(d.id);
    if (!local) summary.decksAdded++;
    if (!local || (d.updated || 0) > (local.updated || 0)) {
      decks.set(d.id, d);
      ops.push({ store: 'decks', put: d });
    }
  }
  for (const c of data.cards) {
    if (!looksLikeCard(c)) continue;
    if (deadAt(c.id) >= (c.updated || 0)) continue;
    if (!decks.has(c.deckId)) continue;
    const local = cards.get(c.id);
    if (!local) {
      summary.cardsAdded++;
      cards.set(c.id, c);
      ops.push({ store: 'cards', put: c });
    } else if ((c.updated || 0) > (local.updated || 0)) {
      summary.cardsUpdated++;
      cards.set(c.id, c);
      ops.push({ store: 'cards', put: c });
    }
  }
  // Lokale Einträge entfernen, die auf dem anderen Gerät später gelöscht wurden
  for (const d of [...decks.values()]) {
    if (deadAt(d.id) >= (d.updated || 0)) {
      decks.delete(d.id);
      ops.push({ store: 'decks', del: d.id });
    }
  }
  for (const c of [...cards.values()]) {
    if (deadAt(c.id) >= (c.updated || 0) || !decks.has(c.deckId)) {
      cards.delete(c.id);
      ops.push({ store: 'cards', del: c.id });
      summary.removed++;
    }
  }
  // Lernverlauf zusammenführen
  const known = new Set(reviews.map((r) => r.id));
  for (const r of data.reviews || []) {
    if (!r || typeof r.id !== 'string' || known.has(r.id) || deadAt(r.id) || !cards.has(r.cardId)) continue;
    reviews.push(r);
    known.add(r.id);
    ops.push({ store: 'reviews', put: r });
  }
  const keep = [];
  for (const r of reviews) {
    if (cards.has(r.cardId) && !deadAt(r.id)) keep.push(r);
    else ops.push({ store: 'reviews', del: r.id });
  }
  reviews = keep.sort((a, b) => a.reviewedAt - b.reviewedAt);
  summary.changed = ops.length > 0;
  ops.push(metaPut('tombstones', tombstones));
  await (fromSync ? writeDb : write)(ops);
  requestPersist();
  return summary;
}
