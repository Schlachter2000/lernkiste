// Wiederholungs-Logik.
// Die eigentliche Berechnung macht FSRS (Free Spaced Repetition Scheduler),
// derselbe Algorithmus, den auch moderne Karteikarten-Apps verwenden.
// Hier steht nur, wie wir ihn benutzen und welche Karte als Nächstes dran ist.

import { fsrs, generatorParameters, createEmptyCard, Rating, State } from './vendor/ts-fsrs.mjs';

export { Rating, State };

export const RATINGS = [
  { rating: Rating.Again, key: '1', label: 'Nochmal', cls: 'again' },
  { rating: Rating.Hard, key: '2', label: 'Schwer', cls: 'hard' },
  { rating: Rating.Good, key: '3', label: 'Gut', cls: 'good' },
  { rating: Rating.Easy, key: '4', label: 'Einfach', cls: 'easy' },
];

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

// Wie Anki: Ein neuer Lerntag beginnt um 4 Uhr morgens.
export const DAY_STARTS_AT_HOUR = 4;
// Wenn sonst nichts mehr dran ist, dürfen Lernkarten bis zu 20 Minuten früher kommen.
export const LEARN_AHEAD_MS = 20 * MIN;

let engine = null;

export function configure({ retention = 0.9, maxInterval = 36500 } = {}) {
  engine = fsrs(
    generatorParameters({
      request_retention: retention,
      maximum_interval: maxInterval,
      enable_fuzz: true,
      enable_short_term: true,
    })
  );
}
configure();

export function startOfDay(now = Date.now()) {
  const d = new Date(now);
  if (d.getHours() < DAY_STARTS_AT_HOUR) d.setDate(d.getDate() - 1);
  d.setHours(DAY_STARTS_AT_HOUR, 0, 0, 0);
  return d.getTime();
}

export function endOfDay(now = Date.now()) {
  const d = new Date(startOfDay(now));
  d.setDate(d.getDate() + 1);
  return d.getTime();
}

// --- Umwandlung zwischen gespeicherter Form (Zahlen) und FSRS-Form (Date) ---

function toEngine(srs) {
  const c = {
    due: new Date(srs.due),
    stability: srs.stability,
    difficulty: srs.difficulty,
    elapsed_days: srs.elapsed_days,
    scheduled_days: srs.scheduled_days,
    learning_steps: srs.learning_steps || 0,
    reps: srs.reps,
    lapses: srs.lapses,
    state: srs.state,
  };
  if (srs.last_review) c.last_review = new Date(srs.last_review);
  return c;
}

function fromEngine(c) {
  return {
    due: c.due.getTime(),
    stability: c.stability,
    difficulty: c.difficulty,
    elapsed_days: c.elapsed_days,
    scheduled_days: c.scheduled_days,
    learning_steps: c.learning_steps || 0,
    reps: c.reps,
    lapses: c.lapses,
    state: c.state,
    last_review: c.last_review ? c.last_review.getTime() : null,
  };
}

export function newSrs(now = Date.now()) {
  return fromEngine(createEmptyCard(new Date(now)));
}

// Berechnet für alle vier Knöpfe, wann die Karte wiederkommen würde.
export function preview(srs, now = Date.now()) {
  const result = engine.repeat(toEngine(srs), new Date(now));
  const out = {};
  for (const { rating } of RATINGS) {
    out[rating] = fromEngine(result[rating].card);
  }
  return out;
}

// Geschätzte Wahrscheinlichkeit (0 bis 1), die Antwort jetzt noch zu wissen.
export function recallChance(srs, now = Date.now()) {
  if (srs.state === State.New) return 0;
  return engine.get_retrievability(toEngine(srs), new Date(now), false);
}

export function formatInterval(ms) {
  if (ms < MIN) return '< 1 Min';
  if (ms < HOUR) return `${Math.round(ms / MIN)} Min`;
  if (ms < DAY) {
    const h = ms / HOUR;
    return `${h < 10 ? Math.round(h * 10) / 10 : Math.round(h)} Std`.replace('.', ',');
  }
  const days = ms / DAY;
  if (days < 30) return `${Math.round(days)} ${Math.round(days) === 1 ? 'Tag' : 'Tage'}`;
  if (days < 365) {
    const m = Math.round((days / 30.4) * 10) / 10;
    return `${String(m).replace('.', ',')} Mon`;
  }
  const y = Math.round((days / 365) * 10) / 10;
  return `${String(y).replace('.', ',')} ${y === 1 ? 'Jahr' : 'Jahre'}`;
}

// Wie lange es bis zum nächsten Termin ist, bezogen auf "jetzt".
export function intervalLabel(srs, now = Date.now()) {
  if (srs.state === State.Review && srs.scheduled_days >= 1) {
    return formatInterval(srs.scheduled_days * DAY);
  }
  return formatInterval(Math.max(0, srs.due - now));
}

// --- Welche Karten sind heute dran? ---

function isLearning(c) {
  return c.srs.state === State.Learning || c.srs.state === State.Relearning;
}

export function bucketCards(cards, { now = Date.now(), newLimit = Infinity } = {}) {
  const end = endOfDay(now);
  const learningNow = [];
  const learningSoon = [];
  const learningLater = [];
  const review = [];
  const fresh = [];
  for (const c of cards) {
    if (c.suspended) continue;
    const s = c.srs;
    if (s.state === State.New) fresh.push(c);
    else if (isLearning(c)) {
      if (s.due <= now) learningNow.push(c);
      else if (s.due <= now + LEARN_AHEAD_MS) learningSoon.push(c);
      else if (s.due < end) learningLater.push(c);
    } else if (s.due < end) review.push(c);
  }
  const byDue = (a, b) => a.srs.due - b.srs.due;
  learningNow.sort(byDue);
  learningSoon.sort(byDue);
  learningLater.sort(byDue);
  review.sort(byDue);
  fresh.sort((a, b) => (a.created - b.created) || (a.order || 0) - (b.order || 0));
  const newCards = fresh.slice(0, Math.max(0, newLimit));
  return { learningNow, learningSoon, learningLater, review, newCards };
}

export function countsFor(cards, opts) {
  const b = bucketCards(cards, opts);
  return {
    newCount: b.newCards.length,
    learnCount: b.learningNow.length + b.learningSoon.length,
    reviewCount: b.review.length,
    laterCount: b.learningLater.length,
    nextLaterDue: b.learningLater.length ? b.learningLater[0].srs.due : null,
  };
}

// Sucht die nächste Karte für eine Lernrunde.
// session merkt sich, wie viele neue und alte Karten schon dran waren,
// damit neue Karten gleichmäßig zwischen die Wiederholungen gemischt werden.
export function pickNext(cards, { now = Date.now(), newLimit = Infinity, session = { newDone: 0, reviewDone: 0 }, avoidId = null } = {}) {
  const b = bucketCards(cards, { now, newLimit });
  if (b.learningNow.length) return { card: b.learningNow[0], kind: 'learning' };

  const R = b.review.length;
  const N = b.newCards.length;
  if (R || N) {
    let takeNew;
    if (!R) takeNew = true;
    else if (!N) takeNew = false;
    else {
      const newProgress = (session.newDone + 1) / (session.newDone + N);
      const reviewProgress = (session.reviewDone + 1) / (session.reviewDone + R);
      takeNew = newProgress <= reviewProgress;
    }
    return takeNew ? { card: b.newCards[0], kind: 'new' } : { card: b.review[0], kind: 'review' };
  }

  if (b.learningSoon.length) {
    // Nicht direkt dieselbe Karte nochmal, falls es eine andere gibt.
    const alt = b.learningSoon.find((c) => c.id !== avoidId);
    return { card: alt || b.learningSoon[0], kind: 'learning' };
  }
  return { card: null, laterCount: b.learningLater.length, nextLaterDue: b.learningLater[0]?.srs.due ?? null };
}
