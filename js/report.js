// Lernstand als Text, den Claude (und Menschen) gut lesen können.
// Dieser Text landet automatisch im Google-Dokument „Lernkiste – Lernstand“.

import { RATINGS, Rating, State, startOfDay, endOfDay, recallChance } from './scheduler.js';

const DAY = 86400000;
const MAX_NEW_PER_DECK = 200;
const MAX_CARDS_PER_GROUP = 400;
const MAX_TEXT = 220;

const RATING_LABEL = Object.fromEntries(RATINGS.map((r) => [r.rating, r.label]));
const LEVELS = ['weak', 'building', 'solid', 'new', 'paused'];

const dateFmt = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
const dateTimeFmt = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

const oneLine = (s) => {
  const t = String(s || '')
    .replace(/\*\*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return t.length > MAX_TEXT ? t.slice(0, MAX_TEXT - 1) + '…' : t;
};

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const percent = (part, all) => (all ? `${Math.round((part / all) * 100)} %` : 'keine Daten');

// Ordnet eine Karte ein. history: alle Antworten zu dieser Karte, älteste zuerst.
export function levelOf(card, history = []) {
  if (card.suspended) return 'paused';
  const s = card.srs;
  if (s.state === State.New) return 'new';
  const last = history.length ? history[history.length - 1].rating : null;
  if (s.state === State.Relearning || last === Rating.Again || last === Rating.Hard) return 'weak';
  if (s.lapses >= 2 && s.stability < 21) return 'weak';
  if (s.state === State.Review && s.stability >= 21) return 'solid';
  return 'building';
}

function successRate(reviews) {
  // Nur echte Wiederholungen zählen, nicht das erste Einprägen am selben Tag.
  const real = reviews.filter((r) => r.stateBefore === State.Review);
  return { n: real.length, text: percent(real.filter((r) => r.rating !== Rating.Again).length, real.length) };
}

export function buildReport({ decks, cards, reviews: unsorted }, now = Date.now()) {
  const reviews = [...unsorted].sort((a, b) => a.reviewedAt - b.reviewedAt);
  const byCard = new Map();
  for (const r of reviews) {
    if (!byCard.has(r.cardId)) byCard.set(r.cardId, []);
    byCard.get(r.cardId).push(r);
  }
  const today = startOfDay(now);
  const weekAgo = startOfDay(now - 6 * DAY);
  const out = [];

  out.push('LERNSTAND AUS DER KARTEIKARTEN-APP „LERNKISTE“');
  out.push(`Stand: ${dateTimeFmt.format(now)} Uhr. Dieses Dokument wird automatisch überschrieben, Änderungen von Hand gehen verloren.`);
  out.push('');
  out.push('So ist es zu lesen:');
  out.push('- „Unsicher“: zuletzt nicht oder nur mit Mühe gewusst oder mehrfach vergessen. Hier besteht der größte Lernbedarf.');
  out.push('- „Im Aufbau“: zuletzt gewusst, aber noch nicht dauerhaft gefestigt.');
  out.push('- „Sitzt“: wird voraussichtlich noch in drei Wochen oder länger gewusst.');
  out.push('- „Noch nie gelernt“: Karte ist angelegt, wurde aber noch nicht abgefragt.');
  out.push('- „Erinnerung“ ist die geschätzte Wahrscheinlichkeit, die Antwort jetzt gerade zu wissen.');
  out.push('- Bewertet wird selbst mit Nochmal (nicht gewusst), Schwer, Gut oder Einfach.');
  out.push('');

  out.push('## Lernaktivität der letzten 14 Tage');
  const perDay = new Map();
  for (const r of reviews) {
    const d = startOfDay(r.reviewedAt);
    if (d < startOfDay(now - 13 * DAY)) continue;
    const e = perDay.get(d) || { n: 0, again: 0 };
    e.n++;
    if (r.rating === Rating.Again) e.again++;
    perDay.set(d, e);
  }
  if (!perDay.size) out.push('In den letzten 14 Tagen wurde nicht gelernt.');
  for (const [d, e] of [...perDay].sort((a, b) => b[0] - a[0])) {
    out.push(`- ${dateFmt.format(d)}${d === today ? ' (heute)' : ''}: ${count(e.n, 'Antwort', 'Antworten')}, davon ${e.again} nicht gewusst`);
  }
  out.push('');

  if (!decks.length) out.push('Es sind noch keine Stapel angelegt.');
  for (const deck of decks) {
    const own = cards.filter((c) => c.deckId === deck.id);
    const groups = Object.fromEntries(LEVELS.map((l) => [l, []]));
    for (const c of own) groups[levelOf(c, byCard.get(c.id))].push(c);
    const deckReviews = reviews.filter((r) => r.deckId === deck.id);
    const week = successRate(deckReviews.filter((r) => r.reviewedAt >= weekAgo));
    const all = successRate(deckReviews);
    const due = own.filter((c) => !c.suspended && c.srs.state !== State.New && c.srs.due < endOfDay(now)).length;
    const lastReview = deckReviews.length ? deckReviews[deckReviews.length - 1].reviewedAt : null;

    out.push(`## Stapel: ${oneLine(deck.name)}`);
    out.push(
      `${count(own.length, 'Karte', 'Karten')}, davon unsicher: ${groups.weak.length}, im Aufbau: ${groups.building.length}, sitzt: ${groups.solid.length}, noch nie gelernt: ${groups.new.length}${groups.paused.length ? `, pausiert: ${groups.paused.length}` : ''}.`
    );
    out.push(`Heute noch zu wiederholen: ${due}. Zuletzt gelernt: ${lastReview ? dateFmt.format(lastReview) : 'noch nie'}.`);
    out.push(`Bei Wiederholungen an späteren Tagen gewusst: ${week.text} in den letzten 7 Tagen (${week.n} Abfragen), ${all.text} insgesamt (${all.n} Abfragen).`);
    out.push('');

    const again = (c) => (byCard.get(c.id) || []).filter((r) => r.rating === Rating.Again).length;
    const line = (c) => {
      const h = byCard.get(c.id) || [];
      const last = h[h.length - 1];
      const facts = [];
      if (last) facts.push(`zuletzt „${RATING_LABEL[last.rating]}“ am ${dateFmt.format(last.reviewedAt)}`);
      // Direkt nach dem Üben sagt die Schätzung noch nichts aus.
      if (!last || last.reviewedAt < today) facts.push(`Erinnerung ${Math.round(recallChance(c.srs, now) * 100)} %`);
      facts.push(`${h.length || c.srs.reps}-mal abgefragt`);
      const missed = again(c);
      if (missed) facts.push(`${missed}-mal nicht gewusst`);
      return `- Frage: ${oneLine(c.front)} | Antwort: ${oneLine(c.back)} | ${facts.join(', ')}`;
    };
    const section = (title, list, max, format) => {
      if (!list.length) return;
      out.push(`### ${title} (${list.length})`);
      for (const c of list.slice(0, max)) out.push(format(c));
      if (list.length > max) out.push(`- … und ${list.length - max} weitere`);
      out.push('');
    };

    groups.weak.sort((a, b) => again(b) - again(a) || a.srs.stability - b.srs.stability);
    groups.building.sort((a, b) => a.srs.stability - b.srs.stability);
    groups.new.sort((a, b) => a.created - b.created);
    section('Unsicher, größter Lernbedarf zuerst', groups.weak, MAX_CARDS_PER_GROUP, line);
    section('Im Aufbau', groups.building, MAX_CARDS_PER_GROUP, line);
    section('Noch nie gelernt', groups.new, MAX_NEW_PER_DECK, (c) => `- ${oneLine(c.front)}`);
    section('Sitzt', groups.solid, MAX_CARDS_PER_GROUP, (c) => `- ${oneLine(c.front)}`);
  }
  return out.join('\n').trim() + '\n';
}
